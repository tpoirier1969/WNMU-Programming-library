// Refresh the Offers Review queue without reloading the page or touching an open editor.
(() => {
  const pageSize = 200;
  let running = false;
  const rowVersion = row => row ? String(row.updated_at ?? '') + '|' + String(row.offer_review_pending === true) : '';

  function ready() {
    return state.supabase && canEdit() && !document.hidden && !state.isLoading &&
      !state.offerLibraryLoading && !state.lookupBusy && !state.inlineAiringEditorId &&
      !els.programForm?.dataset.saving && !els.drawer?.classList.contains('drawer-loading') &&
      (typeof window.WNMUCanRefreshOffers !== 'function' || window.WNMUCanRefreshOffers());
  }

  async function poll() {
    if (running || !ready()) return;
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
      if (!ready() || state.session !== session || state.programs !== library) return;
      const changed = new Set();
      for (const [id, row] of pending) {
        if (initial.get(id) !== rowVersion(row)) changed.add(id);
      }
      for (const row of library) {
        if (row.offer_review_pending === true && !pending.has(String(row.id))) changed.add(String(row.id));
      }
      // Never replace the record currently open in the editor.
      changed.delete(String(state.selectedId ?? ''));
      if (!changed.size) return;
      const updates = new Map();
      const ids = Array.from(changed);
      for (let offset = 0; offset < ids.length; offset += 100) {
        const { data, error } = await state.supabase.from('programs_enriched')
          .select('*').in('id', ids.slice(offset, offset + 100));
        if (error) throw error;
        for (const row of data || []) updates.set(String(row.id), row);
      }
      if (!ready() || state.session !== session || state.programs !== library) return;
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
      if (count) {
        recacheProgramDerived();
        state.templateSourceDirty = true;
        refreshUiAfterProgramMutation('Offers Review refreshed from server.', { renderFilters: false });
      }
    } catch (error) {
      console.warn('Offers Review refresh skipped:', error);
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
