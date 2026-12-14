// Event wiring and keyboard shortcuts
// Extracted from the former monolithic app.js during the v1.5.10 structural refactor.

function bindEvents() {
  const listScroller = getProgramTableScroller();
  if (listScroller) {
    listScroller.tabIndex = 0;
    listScroller.setAttribute('aria-label', 'Program list. Use Up and Down arrows to select programs.');
  }
  let listNavigationBusy = false;
  function revealProgramInList(programId) {
    const scroller = getProgramTableScroller();
    if (!scroller || !scroller.getClientRects().length) return;
    scroller.focus({ preventScroll: true });
    const index = virtualProgramTable.items.findIndex(item => String(item.id) === String(programId));
    if (index < 0) return;
    const findRow = () => Array.from(els.tableBody.querySelectorAll('tr[data-id]')).find(row => row.dataset.id === String(programId));
    let row = findRow();
    if (!row) {
      scroller.scrollTop = index * VIRTUAL_ROW_ESTIMATED_HEIGHT;
      renderVirtualProgramWindow(true);
      row = findRow();
    }
    row?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
  const openProgramFromLibrary = async (programId) => {
    if (!programId || listNavigationBusy) return;
    const keepListFocus = Boolean(window.WNMU_WORKSPACE_TEST && !document.body.classList.contains('workspace-narrow'));
    listNavigationBusy = true;
    try {
      if (window.WNMU_WORKSPACE_TEST && typeof window.WNMUWorkspaceOpenProgram === 'function') {
        await window.WNMUWorkspaceOpenProgram(programId, { keepListFocus });
      } else {
        openEditor(programId);
      }
      if (keepListFocus && String(state.selectedId) === String(programId)) revealProgramInList(programId);
    } finally {
      listNavigationBusy = false;
    }
  };

  // The scrolling container keeps keyboard focus even when virtual rows
  // are replaced, including when a reviewed offer leaves the results.
  listScroller?.addEventListener('keydown', (event) => {
    if (!['ArrowUp', 'ArrowDown'].includes(event.key) || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.isComposing) return;
    const target = event.target;
    if (target !== listScroller && !target.closest('[data-open-program]')) return;
    event.preventDefault();
    if (listNavigationBusy) return;
    const items = virtualProgramTable.items;
    if (!items.length) return;
    const selected = items.findIndex(item => String(item.id) === String(state.selectedId));
    const index = selected < 0
      ? (event.key === 'ArrowDown' ? 0 : items.length - 1)
      : selected + (event.key === 'ArrowDown' ? 1 : -1);
    if (index >= items.length && selected === items.length - 1 &&
        event.key === 'ArrowDown' && state.currentView === 'offers_review' &&
        window.WNMU_WORKSPACE_TEST && typeof window.WNMUWorkspaceFinishLastOffer === 'function') {
      listNavigationBusy = true;
      void (async () => {
        try {
          const finished = await window.WNMUWorkspaceFinishLastOffer(items[selected].id);
          if (finished && listScroller.getClientRects().length) listScroller.focus({ preventScroll: true });
        } finally {
          listNavigationBusy = false;
        }
      })();
      return;
    }
    if (index < 0 || index >= items.length) return;
    void openProgramFromLibrary(items[index].id);
  });

  els.adminBtn.addEventListener('click', () => {
    if (canEdit()) {
      setStatus('Admin mode is already active.');
      return;
    }
    els.authMessage.textContent = '';
    els.authShell.classList.remove('hidden');
    requestAnimationFrame(() => els.loginGitHubBtn?.focus());
  });

  els.loginGitHubBtn?.addEventListener('click', async () => {
    els.authMessage.textContent = 'Sending you to GitHub…';
    const { error } = await state.supabase.auth.signInWithOAuth({
      provider: 'github',
      options: {
        redirectTo: 'https://tpoirier1969.github.io/WNMU-Programming-library/'
      }
    });
    if (error) {
      els.authMessage.textContent = error.message;
      setStatus(error.message);
    }
  });

  els.cancelLoginBtn?.addEventListener('click', () => {
    els.authShell.classList.add('hidden');
    els.authMessage.textContent = '';
  });

  els.logoutBtn.addEventListener('click', async () => {
    await state.supabase.auth.signOut();
    state.session = null;
    updateModeUI();
    setStatus('Signed out. Read-only mode is active.');
  });

  els.newProgramBtn.addEventListener('click', () => { window.location.href = 'program-new.html'; });
  els.monthlyMediaBtn?.addEventListener('click', () => { window.location.href = 'monthly-media.html'; });
  els.holidayCalendarBtn?.addEventListener('click', () => { window.location.href = 'holidays-calendar.html'; });
  els.undoViewBtn?.addEventListener('click', undoViewState);
  els.closeDrawerBtn.addEventListener('click', closeEditor);
  els.drawerBackdrop.addEventListener('click', closeEditor);
  els.programForm.addEventListener('submit', saveProgram);
  document.getElementById('offerReviewedBtn')?.addEventListener('click', () => {
    if (!canEdit() || !els.programForm.dataset.programId || els.drawer.classList.contains('drawer-loading') || els.programForm.dataset.saving === '1') return;
    els.programForm.dataset.markOfferReviewed = '1';
    els.programForm.requestSubmit();
  });
  els.deleteBtn.addEventListener('click', deleteProgram);
  els.restoreBtn?.addEventListener('click', restoreArchivedProgram);
  els.loadTemplateBtn?.addEventListener('click', loadTemplateIntoForm);
  els.togglePbsImportBtn?.addEventListener('click', () => {
    if (!canEdit()) return;
    togglePbsImportPanel();
  });
  els.parsePbsOfferBtn?.addEventListener('click', () => {
    try {
      const parsed = parsePbsOffer(els.pbsOfferInput?.value || '', els.pbsImportMode?.value || 'series');
      state.pbsImportData = parsed;
      renderPbsImportPreview(parsed);
      setStatus('PBS offer parsed. Review the preview, then fill the draft if it looks right.');
    } catch (error) {
      console.error(error);
      state.pbsImportData = null;
      renderPbsImportPreview(null);
      alert(error.message);
      setStatus(error.message);
    }
  });
  els.clearPbsOfferBtn?.addEventListener('click', () => {
    resetPbsImportUi({ clearText: true });
    setStatus('PBS import box cleared.');
    els.pbsOfferInput?.focus();
  });
  els.pbsOfferInput?.addEventListener('input', () => {
    if (!state.pbsImportData) return;
    state.pbsImportData = null;
    renderPbsImportPreview(null);
  });
  els.pbsImportMode?.addEventListener('change', () => {
    if (!state.pbsImportData) return;
    state.pbsImportData = null;
    renderPbsImportPreview(null);
  });
  els.pbsImportPreview?.addEventListener('click', (event) => {
    const applyBtn = event.target.closest('#applyPbsImportBtn');
    if (!applyBtn) return;
    event.preventDefault();
    event.stopPropagation();
    if (!state.pbsImportData) return;
    applyPbsImportToForm(state.pbsImportData);
  });

  ['title', 'nola_eidr'].forEach((field) => {
    els.programForm.elements[field].addEventListener('input', () => {
      renderDuplicateCheck();
      if (field === 'title') updateLookupButtonState();
    });
    els.programForm.elements[field].addEventListener('change', () => {
      renderDuplicateCheck();
      if (field === 'title') updateLookupButtonState();
    });
  });
  els.lookupBtn?.addEventListener('click', performMetadataLookup);
  els.duplicateBtn.addEventListener('click', () => {
    const id = els.programForm.dataset.programId;
    if (!id) return;
    openEditor(id, true);
  });
  els.editorRating?.addEventListener('click', (event) => {
    const button = event.target.closest('[data-editor-rating]');
    if (!button) return;
    event.preventDefault();
    event.stopPropagation();
    if (!canEdit()) return;
    setEditorRating(button.dataset.editorRating);
  });


  // The normal Library page protects against accidental clicks when the browser
  // wakes from the background. The split workspace does not use that guard:
  // it made the first intentional title click disappear.
  if (!window.WNMU_WORKSPACE_TEST) {
    els.windowReactivateShield?.addEventListener('pointerdown', (event) => {
      event.preventDefault();
      event.stopPropagation();
      clearProgramActivationGuard();
    });
    els.windowReactivateShield?.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      clearProgramActivationGuard();
    });

    window.addEventListener('blur', () => {
      armProgramActivationGuard();
    });
    window.addEventListener('focus', () => {
      scheduleProgramActivationGuardRelease();
    });
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') {
        armProgramActivationGuard();
        return;
      }
      if (document.visibilityState === 'visible' && document.hasFocus()) {
        scheduleProgramActivationGuardRelease();
      }
    });

    const swallowWakeActivationClick = (event) => {
      if (!handleWakeActivationInteraction(event.target)) return;
      event.preventDefault();
      event.stopPropagation();
      if (typeof event.stopImmediatePropagation === 'function') event.stopImmediatePropagation();
    };

    document.addEventListener('pointerdown', swallowWakeActivationClick, true);
    document.addEventListener('mousedown', swallowWakeActivationClick, true);
    document.addEventListener('click', (event) => {
      if (!state.suppressNextListWakeClick) return;
      const hitListPanel = Boolean(event.target instanceof Element && event.target.closest('#listPanel'));
      if (!hitListPanel) return;
      state.suppressNextListWakeClick = false;
      event.preventDefault();
      event.stopPropagation();
      if (typeof event.stopImmediatePropagation === 'function') event.stopImmediatePropagation();
    }, true);
  }

  // Keep a virtualized title row stable through a real click. A background
  // render between pointerdown and pointerup can otherwise remove the target.
  els.tableBody?.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || !event.target.closest('[data-open-program]')) return;
    state.programTitlePointerDown = true;
  }, true);
  const releaseTitlePointer = () => {
    if (!state.programTitlePointerDown) return;
    window.setTimeout(() => {
      state.programTitlePointerDown = false;
      if (state.deferredProgramWindowRender) {
        state.deferredProgramWindowRender = false;
        renderVirtualProgramWindow(true);
      }
    }, 0);
  };
  document.addEventListener('pointerup', releaseTitlePointer, true);
  document.addEventListener('pointercancel', releaseTitlePointer, true);
  window.addEventListener('blur', releaseTitlePointer);
  els.tableBody?.addEventListener('click', async (event) => {
    const openBtn = event.target.closest('[data-open-program]');
    if (openBtn) {
      event.stopPropagation();
      if (!window.WNMU_WORKSPACE_TEST && shouldSuppressProgramActivation(event.target)) return;
      openProgramFromLibrary(openBtn.dataset.openProgram);
      return;
    }

    const inlineAiringToggleBtn = event.target.closest('[data-inline-airing-toggle]');
    if (inlineAiringToggleBtn) {
      event.preventDefault();
      event.stopPropagation();
      const nextId = inlineAiringToggleBtn.dataset.inlineAiringToggle;
      state.inlineAiringEditorId = String(state.inlineAiringEditorId || '') === String(nextId) ? null : nextId;
      renderTable();
      return;
    }

    const inlineRatingBtn = event.target.closest('[data-inline-rating-value]');
    if (inlineRatingBtn) {
      event.preventDefault();
      event.stopPropagation();
      if (!canEdit()) return;
      const programId = inlineRatingBtn.dataset.inlineRatingProgram;
      const program = state.programs.find((item) => String(item.id) === String(programId));
      const current = getProgramRating(program);
      const chosen = normalizeRating(inlineRatingBtn.dataset.inlineRatingValue);
      const nextRating = current != null && current === chosen ? null : chosen;
      const editor = inlineRatingBtn.closest('[data-inline-rating-editor]');

      setProgramRatingLocal(programId, nextRating);
      if (editor) {
        renderInlineRatingEditorState(editor, nextRating);
        editor.classList.add('saving');
      }
      syncInlineRatingEditors(programId);
      setStatus('Saving rating…');

      try {
        await persistProgramRating(programId, nextRating, { refreshUi: false, statusMessage: 'Saved rating.' });
        if (els.ratingFilter?.value) renderTable();
        persistProgramsCache();
        state.lastAppliedViewState = snapshotViewState();
        syncUndoButton();
        setStatus('Saved rating.');
      } catch (error) {
        console.error(error);
        syncInlineRatingEditors(programId);
        alert(`${error.message}

The rating is still shown locally in this browser, but it may not have synced to the database.`);
        setStatus(error.message);
      } finally {
        if (editor) editor.classList.remove('saving');
      }
      return;
    }

    const inlineSaveBtn = event.target.closest('[data-inline-airing-save]');
    if (inlineSaveBtn) {
      event.preventDefault();
      event.stopPropagation();
      if (!canEdit()) {
        alert('Read-only mode. Use Admin sign in with GitHub to make changes.');
        return;
      }
      const editor = inlineSaveBtn.closest('[data-inline-airing-editor]');
      if (!editor) return;
      const programId = inlineSaveBtn.dataset.inlineAiringSave;
      const aired131 = editor.querySelector('[data-inline-airing-field="aired_13_1"]')?.value || '';
      const aired133 = editor.querySelector('[data-inline-airing-field="aired_13_3"]')?.value || '';
      const originalLabel = inlineSaveBtn.textContent;
      inlineSaveBtn.disabled = true;
      inlineSaveBtn.textContent = 'Saving…';
      try {
        await saveInlineAirings(programId, { aired_13_1: aired131, aired_13_3: aired133 });
      } catch (error) {
        console.error(error);
        alert(error.message);
        setStatus(error.message);
      } finally {
        inlineSaveBtn.disabled = false;
        inlineSaveBtn.textContent = originalLabel;
      }
      return;
    }

    const copyBtn = event.target.closest('[data-copy-note]');
    if (copyBtn) {
      event.stopPropagation();
      await handleCopyNote(copyBtn.dataset.copyNote, copyBtn);
      return;
    }
    if (event.target.closest('.inline-airing-editor') || isInteractiveElement(event.target)) return;
    const row = event.target.closest('tr[data-id]');
    if (!row) return;
    if (!window.WNMU_WORKSPACE_TEST && shouldSuppressProgramActivation(event.target)) return;
    openProgramFromLibrary(row.dataset.id);
  });

  els.tableBody?.addEventListener('keydown', async (event) => {
    if (event.key !== 'Enter') return;
    const input = event.target.closest('[data-inline-airing-field]');
    if (!input) return;
    event.preventDefault();
    event.stopPropagation();
    const editor = input.closest('[data-inline-airing-editor]');
    const saveBtn = editor?.querySelector('[data-inline-airing-save]');
    if (saveBtn) saveBtn.click();
  });

  ['focusin', 'pointerdown', 'mousedown'].forEach((eventName) => {
    els.tableBody?.addEventListener(eventName, (event) => {
      if (!event.target.closest('.inline-airing-editor')) return;
      event.stopPropagation();
    }, true);
  });

  document.addEventListener('keydown', (event) => {
    if (!event.ctrlKey || !event.shiftKey || event.altKey || event.metaKey || event.key.toLowerCase() !== 'f') return;
    if (!els.searchInput) return;
    event.preventDefault();
    els.searchInput.focus();
    if (typeof els.searchInput.select === 'function') els.searchInput.select();
  });

  els.searchInput?.addEventListener('input', scheduleSearchUpdate);
  els.searchInput?.addEventListener('blur', flushSearchUpdate);
  els.searchInput?.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      flushSearchUpdate();
    }
  });

  [els.codeFilter, els.topicFilter, els.secondaryTopicFilter, els.regionFilter, els.lengthFilter, els.distributorFilter, els.programTypeFilter, els.statusFilter, els.searchFieldSelect, els.ratingFilter, els.simulcastFilter, els.rightsWindowStartFilter, els.rightsWindowEndFilter]
    .filter(Boolean)
    .forEach((el) => el.addEventListener('change', updateQueryStatus));

  els.programForm.elements.distributor.addEventListener('change', updateVoteVisibility);
  els.programForm.elements.distributor.addEventListener('input', updateVoteVisibility);

  ['rights_begin', 'rights_end'].forEach((field) => {
    const input = els.programForm.elements[field];
    const proxy = els.programForm.elements[`${field}_picker`];
    const pickerBtn = els.programForm.querySelector(`[data-date-picker="${field}"]`);
    if (!input) return;
    const normalizeDateField = () => {
      const normalized = normalizeIsoDate(input.value);
      if (normalized) input.value = formatShortDateInput(normalized);
      syncDateProxyField(field);
    };
    input.addEventListener('blur', normalizeDateField);
    input.addEventListener('change', normalizeDateField);
    if (proxy) {
      proxy.addEventListener('change', () => {
        if (proxy.value) input.value = formatShortDateInput(proxy.value);
        syncDateProxyField(field);
        input.dispatchEvent(new Event('change', { bubbles: true }));
        requestAnimationFrame(() => input.focus());
      });
    }
    if (pickerBtn && proxy) {
      pickerBtn.addEventListener('click', () => {
        syncDateProxyField(field);
        if (typeof proxy.showPicker === 'function') {
          proxy.showPicker();
          return;
        }
        proxy.focus();
        proxy.click();
      });
    }
  });

  els.clearCodeFilter?.addEventListener('click', () => {
    clearMultiSelect(els.codeFilter);
    updateQueryStatus();
  });
  els.clearTopicFilter?.addEventListener('click', () => {
    clearMultiSelect(els.topicFilter);
    updateQueryStatus();
  });
  els.clearSecondaryTopicFilter?.addEventListener('click', () => {
    clearMultiSelect(els.secondaryTopicFilter);
    updateQueryStatus();
  });
  els.clearLengthFilter?.addEventListener('click', () => {
    clearMultiSelect(els.lengthFilter);
    updateQueryStatus();
  });
  els.clearRightsWindowFilter?.addEventListener('click', () => {
    if (els.rightsWindowStartFilter) els.rightsWindowStartFilter.value = '';
    if (els.rightsWindowEndFilter) els.rightsWindowEndFilter.value = '';
    updateQueryStatus();
  });
  els.setRightsWindowMonthBtn?.addEventListener('click', () => {
    const today = new Date();
    const year = today.getFullYear();
    const month = today.getMonth();
    const start = new Date(year, month, 1);
    const end = new Date(year, month + 1, 0);
    const toIso = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    if (els.rightsWindowStartFilter) els.rightsWindowStartFilter.value = toIso(start);
    if (els.rightsWindowEndFilter) els.rightsWindowEndFilter.value = toIso(end);
    updateQueryStatus();
  });
  els.resetFiltersBtn?.addEventListener('click', resetFilters);

  document.querySelectorAll('[data-sort-field]').forEach((button) => {
    button.addEventListener('click', () => setSort(button.dataset.sortField));
  });

  els.showFiltersBtn?.addEventListener('click', () => setMobileSection('filters'));
  els.showProgramsBtn?.addEventListener('click', () => setMobileSection('programs'));
  MOBILE_SECTION_MEDIA.addEventListener?.('change', handleMobileLayoutChange);

  els.quickStrip.addEventListener('click', (event) => {
    const btn = event.target.closest('[data-view]');
    if (!btn) return;
    state.currentView = btn.dataset.view === 'expired' ? 'archived' : btn.dataset.view;
    syncQuickViewState();
    els.statusFilter.value = '';
    updateQueryStatus();
  });

  els.exportBtn.addEventListener('click', exportCurrentView);
  els.refreshBtn.addEventListener('click', async () => {
    await loadEverything({ forceFresh: true });
  });

  document.addEventListener('keydown', (event) => {
    const formIsOpen = !els.drawer.classList.contains('hidden');
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's' && formIsOpen) {
      event.preventDefault();
      els.programForm.requestSubmit();
    }
    if (event.key === 'Escape' && formIsOpen) {
      closeEditor();
    }
    if (event.key.toLowerCase() === 'n' && !isInteractiveElement(document.activeElement) && canEdit()) {
      event.preventDefault();
      openEditor();
    }
  });

  els.programForm.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' || event.isComposing || event.shiftKey || event.ctrlKey || event.metaKey || event.altKey) return;
    const field = event.target;
    if (!canEdit() || !field.name || !['INPUT','TEXTAREA'].includes(field.tagName) ||
        ['submit','button','checkbox','radio','hidden','date'].includes(field.type) ||
        field.closest('.template-tools, .pbs-import-tools, .lookup-tools')) return;
    event.preventDefault();
    if (event.repeat || els.drawer.classList.contains('drawer-loading') || els.programForm.dataset.saving === '1') return;
    els.programForm.requestSubmit();
  });
}

document.addEventListener('DOMContentLoaded', init);