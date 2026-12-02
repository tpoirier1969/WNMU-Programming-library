// Refresh the Offers Review queue without reloading the page or touching an open editor.
(() => {
  const pageSize = 200;
  let running = false;
  const rowVersion = row => row ? String(row.updated_at ?? '') + '|' + String(row.offer_review_pending === true) : '';

  function canCheck() {
    return state.supabase && canEdit() && !document.hidden && !state.isLoading &&
      !state.offerLibraryLoading && !window.__wnmuVersionGateActive;
  }

  // The list-only refresh never rewrites the main editor. A stored
  // inlineAiringEditorId can remain set after the row leaves the viewport.
  // Only a live inline draft or actual save needs to block a list redraw.
  function refreshBlocker() {
    if (els.programForm?.dataset.saving === '1') return 'A program is being saved. Try Refresh now again after it finishes.';
    for (const editor of els.tableBody?.querySelectorAll('[data-inline-airing-editor]') || []) {
      if (editor.querySelector('[data-inline-airing-save]')?.disabled) {
        return 'Quick air dates are being saved. Try Refresh now again after the save finishes.';
      }
      for (const input of editor.querySelectorAll('[data-inline-airing-field]')) {
        if (input.value !== input.defaultValue) {
          return 'There are unsaved Quick air dates in the program list. Save them before refreshing the list.';
        }
      }
    }
    return '';
  }

  let notice;
  function hideNotice() {
    if (notice) notice.hidden = true;
  }

  function showNotice(message = 'Program offer data has been updated. Refresh the library?') {
    if (!notice) {
      notice = document.createElement('section');
      notice.id = 'offerReviewRefreshNotice';
      notice.setAttribute('role', 'region');
      notice.setAttribute('aria-label', 'Program offer data updated');
      notice.style.cssText = 'position:fixed;top:16px;left:50%;transform:translateX(-50%);z-index:9800;width:min(420px,calc(100vw - 32px));box-sizing:border-box;padding:18px;border:1px solid #9aaebd;border-radius:12px;background:#fff;color:#203344;box-shadow:0 8px 32px #0004;';
      notice.innerHTML = '<strong style="display:block;font-size:1.05rem">Program offer data updated</strong><p data-offer-message role="status" style="margin:10px 0 14px"></p><div style="display:flex;justify-content:flex-end;gap:10px"><button type="button" data-offer-later>Later</button><button type="button" data-offer-refresh style="background:#176a80;color:#fff;border:1px solid #176a80;border-radius:6px;padding:8px 14px">Refresh now</button></div>';
      notice.querySelector('[data-offer-later]').addEventListener('click', hideNotice);
      notice.querySelector('[data-offer-refresh]').addEventListener('click', () => { void poll(true); });
      document.body.appendChild(notice);
    }
    notice.querySelector('[data-offer-message]').textContent = message;
    notice.hidden = false;
  }

  async function poll(approved = false) {
    if (running || !canCheck()) return;
    if (approved) {
      const blocker = refreshBlocker();
      if (blocker) { showNotice(blocker); return; }
    }
    running = true;
    const session = state.session;
    const library = state.programs;
    const initial = new Map(library.map(row => [String(row.id), rowVersion(row)]));
    try {
      const pending = new Map();
      for (let offset = 0; ; offset += pageSize) {
        const { data, error } = await state.supabase.from('programs_enriched')
          .select('id,updated_at,offer_review_pending')
          .eq('offer_review_pending', true).order('id', { ascending: true })
          .range(offset, offset + pageSize - 1);
        if (error) throw error;
        for (const row of data || []) pending.set(String(row.id), row);
        if ((data || []).length < pageSize) break;
      }
      if (!canCheck() || state.session !== session || state.programs !== library) return;
      const changed = new Set();
      for (const [id, row] of pending) {
        if (initial.get(id) !== rowVersion(row)) changed.add(id);
      }
      for (const row of library) {
        if (row.offer_review_pending === true && !pending.has(String(row.id))) changed.add(String(row.id));
      }
      // Never replace the record currently open in the editor.
      changed.delete(String(state.selectedId ?? ''));
      // Keep the visible inline editor's source row untouched during refresh.
      // The redraw is safe because refreshBlocker checks for unsaved inline values.
      if (!changed.size) { hideNotice(); return; }
      if (!approved) {
        showNotice('Program offer data has been updated. Refresh the library?');
        return;
      }
      const updates = new Map();
      const ids = Array.from(changed);
      for (let offset = 0; offset < ids.length; offset += 100) {
        const { data, error } = await state.supabase.from('programs_enriched')
          .select('*').in('id', ids.slice(offset, offset + 100));
        if (error) throw error;
        for (const row of data || []) updates.set(String(row.id), row);
      }
      if (!canCheck() || state.session !== session || state.programs !== library) {
        showNotice('The library state changed during the refresh. Try Refresh now again.');
        return;
      }
      const blocker = refreshBlocker();
      if (blocker) { showNotice(blocker); return; }
      const current = new Map(library.map(row => [String(row.id), row]));
      let count = 0;
      for (const id of ids) {
        if (id === String(state.selectedId ?? '')) continue;
        // A save/review action while the request was in flight wins over this poll.
        if ((initial.get(id) || '') !== rowVersion(current.get(id))) continue;
        const row = updates.get(id);
        if (row) {
          if (rowVersion(current.get(id)) === rowVersion(row)) continue;
          const program = applyRatingOverlayToProgram(row);
          mergeProgramIntoState(program);
          syncLookupsFromProgram(program);
          count++;
        } else if (current.get(id)?.offer_review_pending === true) {
          // A deleted pending record is no longer part of the library.
          const index = state.programs.findIndex(item => String(item.id) === id);
          if (index >= 0) { state.programs.splice(index, 1); count++; }
        }
      }
      hideNotice();
      if (count) {
        recacheProgramDerived();
        state.templateSourceDirty = true;
        // List-only updates must not trigger the workspace's selection-clear
        // watcher or rebuild editor controls. Preserve even unsaved new drafts.
        state.offerReviewListOnlyRefresh = true;
        try {
          refreshUiAfterProgramMutation('Offers Review refreshed from server.', { renderFilters: false });
        } finally {
          state.offerReviewListOnlyRefresh = false;
        }
      }
    } catch (error) {
      console.warn('Offers Review refresh skipped:', error);
      if (approved) showNotice('Unable to refresh the library. Your current view has not been replaced. Try again later.');
    } finally {
      running = false;
    }
  }

  // Focus and visibility events can arrive together during a tab switch.
  // Coalesce them into one check per activation, with no periodic polling.
  let activationTimer;
  function onActivation() {
    if (document.hidden) return;
    window.clearTimeout(activationTimer);
    activationTimer = window.setTimeout(() => {
      activationTimer = undefined;
      void poll();
    }, 150);
  }
  document.addEventListener('visibilitychange', onActivation);
  window.addEventListener('focus', onActivation);
})();
