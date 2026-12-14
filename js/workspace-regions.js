// v1.5.166 — saved multi-region classification, with automatic and editorial tags.
// Regional metadata is in program_regions, not in the legacy Uses code.
(() => {
  'use strict';
  if (!window.WNMU_WORKSPACE_TEST || window.__wnmuRegionsInstalled) return;
  window.__wnmuRegionsInstalled = true;

  const REGIONS = Object.freeze([
    'Local', 'Michigan', 'MI-WI', 'Great Lakes', 'National', 'North America', 'World'
  ]);
  let byProgram = new Map();
  let loadInProgress = null;
  const byId = (id) => document.getElementById(id);
  const array = (v) => Array.isArray(v) ? v : [];

  function tagsFor(program) {
    const id = typeof program === 'object' ? program?.id : program;
    const row = byProgram.get(String(id || ''));
    if (!row) return [];
    const removed = new Set(array(row.removed_tags));
    return REGIONS.filter((tag) =>
      (array(row.auto_tags).includes(tag) || array(row.added_tags).includes(tag)) &&
      !removed.has(tag));
  }

  function repaint() {
    state.regionDataRevision = (state.regionDataRevision || 0) + 1;
    if (typeof renderTable === 'function') renderTable();
    if (typeof window.WNMUWorkspaceFilterUi?.updateSummary === 'function')
      window.WNMUWorkspaceFilterUi.updateSummary();
    renderEditor();
  }

  // Full paginated fetch. Supabase's default REST response limit is 1,000.
  async function reload() {
    if (!state.supabase) return;
    if (loadInProgress) return loadInProgress;
    loadInProgress = (async () => {
      const next = new Map();
      for (let from = 0; ; from += 1000) {
        const { data, error } = await state.supabase.from('program_regions')
          .select('program_id,auto_tags,added_tags,removed_tags')
          .order('program_id', { ascending: true })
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

  function renderEditor() {
    const holder = byId('programRegionCheckboxes');
    const message = byId('programRegionMessage');
    const form = byId('programForm');
    if (!holder || !form) return;
    const id = String(form.dataset.programId || '');
    const row = byProgram.get(id);
    const editable = Boolean(id && typeof canEdit === 'function' && canEdit());
    const activeTags = new Set(tagsFor(id));
    holder.replaceChildren();

    REGIONS.forEach((tag) => {
      const label = document.createElement('label');
      label.className = 'program-region-option';
      const checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.dataset.regionTag = tag;
      checkbox.checked = activeTags.has(tag);
      checkbox.disabled = !editable;
      checkbox.setAttribute('aria-label', 'Tag ' + tag);
      const name = document.createElement('span');
      name.textContent = tag;
      label.append(checkbox, name);
      if (array(row?.auto_tags).includes(tag)) {
        const source = document.createElement('small');
        source.className = 'program-region-auto';
        source.textContent = 'auto';
        source.title = 'Automatically identified from the distributor or geographic references';
        label.appendChild(source);
      }
      holder.appendChild(label);
    });

    if (message) message.textContent = !id ? 'Automatically tagged after saving.' : '';
  }

  async function saveTag(tag, checked) {
    const form = byId('programForm');
    const holder = byId('programRegionCheckboxes');
    const message = byId('programRegionMessage');
    const id = String(form?.dataset.programId || '');
    if (!id || !REGIONS.includes(tag) || typeof canEdit !== 'function' || !canEdit()) {
      renderEditor(); return;
    }
    const current = byProgram.get(id) || { program_id: id, auto_tags: [], added_tags: [], removed_tags: [] };
    const added = new Set(array(current.added_tags));
    const removed = new Set(array(current.removed_tags));
    if (checked) { added.add(tag); removed.delete(tag); }
    else { removed.add(tag); added.delete(tag); }
    holder?.querySelectorAll('input[type="checkbox"]').forEach((input) => { input.disabled = true; });
    if (message) message.textContent = 'Saving region tags…';
    try {
      const { data, error } = await state.supabase.from('program_regions')
        .update({ added_tags: [...added], removed_tags: [...removed], updated_at: new Date().toISOString() })
        .eq('program_id', id)
        .select('program_id,auto_tags,added_tags,removed_tags')
        .single();
      if (error) throw error;
      byProgram.set(id, data);
      repaint();
      if (String(form?.dataset.programId || '') === id && message)
        message.textContent = 'Region tags saved. Your manual choices override automatic suggestions.';
    } catch (error) {
      console.error('Region tag save failed:', error);
      if (String(form?.dataset.programId || '') === id) {
        renderEditor();
        if (message) message.textContent = 'Could not save region tags: ' + error.message;
      }
    }
  }

  function install() {
    // All existing view/filter/edit wrappers have already been installed.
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
      openEditor = function regionAwareOpenEditor(...args) {
        const result = original.apply(this, args);
        renderEditor();
        return result;
      };
    }

    byId('programRegionCheckboxes')?.addEventListener('change', (event) => {
      const control = event.target.closest('input[data-region-tag]');
      if (control) void saveTag(control.dataset.regionTag, control.checked);
    });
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
      '#programRegionEditor .program-region-heading{font-weight:800;font-size:.79rem;margin-bottom:6px}',
      '#programRegionCheckboxes{display:flex;align-items:center;flex-wrap:wrap;gap:6px 13px}',
      '#programRegionCheckboxes .program-region-option{display:inline-flex;flex-direction:row;align-items:center;gap:4px;margin:0;font-size:.76rem;white-space:nowrap}',
      '#programRegionCheckboxes .program-region-option input{margin:0;min-height:14px;width:15px;height:15px;accent-color:#006c7b}',
      '#programRegionCheckboxes .program-region-auto{font-size:.65rem;color:#53737b}',
      '#programRegionMessage{display:block;font-size:.69rem;color:#496a72;margin-top:4px}',
      '#programRegionMessage:empty{display:none}'
    ].join('\n');
    document.head.appendChild(styles);
    // Deferred scripts run after the HTML is parsed; install before the
    // earlier DOMContentLoaded listeners begin their initial database load.
    renderEditor();
  }

  window.WNMUProgramRegions = Object.freeze({ REGIONS, tagsFor, reload });
  install();
})();
