// WNMU Programming Library: persistent automatic and editorial regional classifications.
// Explicit manual selections are an exact, protected set; a new record without
// manual selections remains automatically classified.
(() => {
  'use strict';
  if (!window.WNMU_WORKSPACE_TEST || window.__wnmuRegionsInstalled) return;
  window.__wnmuRegionsInstalled = true;

  const REGIONS = Object.freeze([
    'Local', 'Michigan', 'MI-WI', 'Great Lakes', 'National', 'North America', 'World'
  ]);
  const COLUMNS = 'program_id,auto_tags,added_tags,removed_tags,manual_locked';
  const byId = (id) => document.getElementById(id);
  const array = (value) => Array.isArray(value) ? value : [];
  let byProgram = new Map();
  let loadInProgress = null;
  let newDraft = new Set();
  let newDraftTouched = false;
  let savingTags = false;

  function tagsFor(program) {
    const id = typeof program === 'object' ? program?.id : program;
    const row = byProgram.get(String(id || ''));
    if (!row) return [];
    if (row.manual_locked) {
      return REGIONS.filter((tag) => array(row.added_tags).includes(tag));
    }
    const removed = new Set(array(row.removed_tags));
    return REGIONS.filter((tag) =>
      (array(row.auto_tags).includes(tag) || array(row.added_tags).includes(tag)) &&
      !removed.has(tag));
  }

  function repaint() {
    state.regionDataRevision = (state.regionDataRevision || 0) + 1;
    if (typeof renderTable === 'function') renderTable();
    window.WNMUWorkspaceFilterUi?.updateSummary?.();
    renderEditor();
  }

  async function reload() {
    if (!state.supabase) return 0;
    if (loadInProgress) return loadInProgress;
    loadInProgress = (async () => {
      const next = new Map();
      for (let from = 0; ; from += 1000) {
        const { data, error } = await state.supabase.from('program_regions')
          .select(COLUMNS).order('program_id', { ascending: true })
          .range(from, from + 999);
        if (error) throw error;
        const rows = data || [];
        rows.forEach((row) => next.set(String(row.program_id), row));
        if (rows.length < 1000) break;
      }
      byProgram = next;
      repaint();
      return next.size;
    })();
    try { return await loadInProgress; }
    finally { loadInProgress = null; }
  }

  function message(value) {
    const el = byId('programRegionMessage');
    if (el) el.textContent = value || '';
  }

  function renderEditor() {
    const holder = byId('programRegionCheckboxes');
    const form = byId('programForm');
    const reset = byId('programRegionAutomaticBtn');
    if (!holder || !form) return;
    const id = String(form.dataset.programId || '');
    const row = byProgram.get(id);
    const editable = typeof canEdit === 'function' && canEdit();
    const activeTags = new Set(id ? tagsFor(id) : newDraft);
    holder.replaceChildren();

    REGIONS.forEach((tag) => {
      const label = document.createElement('label');
      label.className = 'program-region-option';
      const checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.dataset.regionTag = tag;
      checkbox.checked = activeTags.has(tag);
      checkbox.disabled = !editable || savingTags;
      checkbox.setAttribute('aria-label', 'Tag ' + tag);
      const text = document.createElement('span');
      text.textContent = tag;
      label.append(checkbox, text);
      if (id && !row?.manual_locked && array(row?.auto_tags).includes(tag)) {
        const badge = document.createElement('small');
        badge.className = 'program-region-auto';
        badge.textContent = 'auto';
        badge.title = 'Suggested from distributor or geographic references';
        label.appendChild(badge);
      }
      holder.appendChild(label);
    });

    if (reset) {
      const manual = id ? Boolean(row?.manual_locked) : newDraftTouched;
      reset.hidden = !manual || !editable;
      reset.disabled = savingTags;
    }
    if (!id) {
      message(newDraftTouched ? 'Your selected regions will be saved exactly as marked.' :
        'Leave these untouched for automatic regional classification.');
    } else if (row?.manual_locked) {
      message('Manual regions: automatic tagging will not change this selection.');
    } else {
      message('Automatically classified. Checking or unchecking a region sets a protected manual selection.');
    }
  }

  async function persistManual(programId, tags, locked) {
    if (!state.supabase) throw Error('Library database is not connected.');
    const payload = {
      manual_locked: Boolean(locked),
      added_tags: locked ? REGIONS.filter((tag) => tags.has(tag)) : [],
      removed_tags: [],
      updated_at: new Date().toISOString()
    };
    const { data, error } = await state.supabase.from('program_regions')
      .update(payload).eq('program_id', programId).select(COLUMNS).single();
    if (error) throw error;
    if (!data || String(data.program_id) !== String(programId)) {
      throw Error('Region tags were not confirmed in the database.');
    }
    byProgram.set(String(programId), data);
    repaint();
    return data;
  }

  // Called by the program save workflow AFTER the database assigns an ID,
  // but BEFORE it closes/resets the new-program editor.
  async function saveForNewProgram(programId) {
    if (!newDraftTouched) return { manual: false };
    if (!programId) throw Error('Cannot save manual regions without a program ID.');
    const chosen = new Set(newDraft);
    await persistManual(programId, chosen, true);
    return { manual: true, tags: [...chosen] };
  }

  async function changeTag(tag, checked) {
    if (!REGIONS.includes(tag) || typeof canEdit !== 'function' || !canEdit()) {
      renderEditor(); return;
    }
    const id = String(byId('programForm')?.dataset.programId || '');
    if (!id) {
      if (checked) newDraft.add(tag); else newDraft.delete(tag);
      newDraftTouched = true;
      renderEditor();
      return;
    }
    if (savingTags) { renderEditor(); return; }
    const next = new Set(tagsFor(id));
    if (checked) next.add(tag); else next.delete(tag);
    savingTags = true;
    renderEditor();
    let failure = null;
    try {
      await persistManual(id, next, true);
    } catch (error) {
      console.error('Region tag save failed:', error);
      failure = error;
    } finally {
      savingTags = false;
      renderEditor();
      if (failure) message('Region change not saved: ' + failure.message);
    }
  }

  async function useAutomatic() {
    if (typeof canEdit !== 'function' || !canEdit()) return;
    const id = String(byId('programForm')?.dataset.programId || '');
    if (!id) {
      newDraft = new Set();
      newDraftTouched = false;
      renderEditor();
      return;
    }
    if (savingTags) return;
    savingTags = true;
    renderEditor();
    let failure = null;
    try {
      await persistManual(id, new Set(), false);
    } catch (error) {
      console.error('Resetting automatic regions failed:', error);
      failure = error;
    } finally {
      savingTags = false;
      renderEditor();
      if (failure) message('Could not restore automatic regions: ' + failure.message);
    }
  }

  function install() {
    if (typeof loadPrograms === 'function') {
      const original = loadPrograms;
      loadPrograms = async function regionAwareLoadPrograms(...args) {
        const result = await original.apply(this, args);
        try { await reload(); }
        catch (error) { console.error('Regional classifications unavailable:', error); }
        return result;
      };
    }
    if (typeof refreshUiAfterProgramMutation === 'function') {
      const original = refreshUiAfterProgramMutation;
      refreshUiAfterProgramMutation = function regionAwareMutationRefresh(...args) {
        const result = original.apply(this, args);
        reload().catch((error) => console.error('Could not refresh regional tags:', error));
        return result;
      };
    }
    if (typeof openEditor === 'function') {
      const original = openEditor;
      openEditor = function regionAwareOpenEditor(id = null, duplicate = false, options = {}) {
        newDraft = duplicate && id ? new Set(tagsFor(id)) : new Set();
        newDraftTouched = Boolean(duplicate && newDraft.size);
        const result = original.call(this, id, duplicate, options);
        renderEditor();
        return result;
      };
    }
    byId('programRegionCheckboxes')?.addEventListener('change', (event) => {
      const checkbox = event.target.closest('input[data-region-tag]');
      if (checkbox) void changeTag(checkbox.dataset.regionTag, checkbox.checked);
    });
    byId('programRegionAutomaticBtn')?.addEventListener('click', () => void useAutomatic());
    byId('clearRegionFilter')?.addEventListener('click', () => {
      const select = byId('regionFilter');
      if (!select) return;
      Array.from(select.options).forEach((option) => { option.selected = false; });
      select.dispatchEvent(new Event('change', { bubbles: true }));
    });

    const styles = document.createElement('style');
    styles.id = 'wnmu-region-editor-styles';
    styles.textContent = [
      '#programRegionEditor{border:1px solid rgba(20,96,119,.2);border-radius:9px;padding:9px 10px;min-width:0}',
      '#programRegionEditor .program-region-heading{font-weight:800;font-size:.79rem;margin-bottom:6px;display:flex;gap:8px;align-items:center}',
      '#programRegionCheckboxes{display:flex;align-items:center;flex-wrap:wrap;gap:6px 13px}',
      '#programRegionCheckboxes .program-region-option{display:inline-flex;flex-direction:row;align-items:center;gap:4px;margin:0;font-size:.76rem;white-space:nowrap}',
      '#programRegionCheckboxes .program-region-option input{margin:0;min-height:14px;width:15px;height:15px;accent-color:#006c7b}',
      '#programRegionCheckboxes .program-region-auto{font-size:.65rem;color:#53737b}',
      '#programRegionMessage{display:block;font-size:.69rem;color:#496a72;margin-top:4px}',
      '#programRegionMessage:empty{display:none}',
      '#programRegionAutomaticBtn[hidden]{display:none !important}',
      '#programRegionAutomaticBtn{font-size:.69rem;min-height:23px;padding:2px 6px}'
    ].join('\n');
    document.head.appendChild(styles);
    renderEditor();
  }

  window.WNMUProgramRegions = Object.freeze({
    REGIONS, tagsFor, reload, saveForNewProgram, renderEditor
  });
  install();
})();