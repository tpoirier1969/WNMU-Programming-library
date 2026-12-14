// v1.5.163 — optional compact filter mode for the WNMU Programming workspace.
// Retains the existing Full / Hide filters control and never changes filter values.
(() => {
  'use strict';
  if (!window.WNMU_WORKSPACE_TEST || window.__wnmuCompactFiltersInstalled) return;
  window.__wnmuCompactFiltersInstalled = true;

  const KEY = 'wnmu-programming-workspace-filters-compact';
  const get = (id) => document.getElementById(id);
  let compact = false;

  try { compact = window.localStorage?.getItem(KEY) === '1'; } catch (_) {}

  function update() {
    const controls = get('controlsPanel');
    const button = get('workspaceFilterCompactBtn');
    if (!controls || !button) return;
    controls.classList.toggle('workspace-filters-compact', compact);
    button.textContent = compact ? 'Full filters' : 'Compact filters';
    button.setAttribute('aria-pressed', compact ? 'true' : 'false');
    button.title = compact
      ? 'Show every filter field'
      : 'Keep quick filters visible and give more room to the program list';
  }

  function toggle() {
    compact = !compact;
    try { window.localStorage?.setItem(KEY, compact ? '1' : '0'); } catch (_) {}
    // Reveal a hidden panel through its existing toggle if necessary.
    const controls = get('controlsPanel');
    if (controls?.classList.contains('workspace-filters-collapsed')) {
      get('workspaceFilterToggleBtn')?.click();
    }
    update();
  }

  function install() {
    const controls = get('controlsPanel');
    const row = get('workspaceFilterToggleRow');
    const oldButton = get('workspaceFilterToggleBtn');
    const summary = get('workspaceActiveFilters');
    if (!controls || !row || !oldButton || !summary) {
      // Workspace bar is installed in a queued animation frame.
      window.requestAnimationFrame(install);
      return;
    }
    if (get('workspaceFilterCompactBtn')) return;

    const style = document.createElement('style');
    style.id = 'workspaceCompactFiltersStylesV15163';
    style.textContent = [
      'body.workspace-test-page #controlsPanel .workspace-filter-toggle-row {',
      'grid-template-columns: auto auto minmax(0, 1fr) !important;}',
      'body.workspace-test-page #workspaceFilterCompactBtn {',
      'min-height:28px !important;padding:4px 9px !important;',
      'border-radius:999px !important;font-size:.74rem !important;white-space:nowrap !important;}',
      'body.workspace-test-page #controlsPanel.workspace-filters-compact #workspaceFilterBody .filters-grid,',
      'body.workspace-test-page #controlsPanel.workspace-filters-compact #workspaceFilterBody .filter-foot {',
      'display:none !important;}',
      'body.workspace-test-page #controlsPanel.workspace-filters-compact #quickStrip {',
      'margin-bottom:0 !important;}',
      '@media (max-width:540px){',
      'body.workspace-test-page #controlsPanel .workspace-filter-toggle-row {gap:4px !important;}',
      'body.workspace-test-page #workspaceFilterToggleBtn,',
      'body.workspace-test-page #workspaceFilterCompactBtn {',
      'font-size:.67rem !important;padding:4px 6px !important;}}'
    ].join('\n');
    document.head.appendChild(style);

    const button = document.createElement('button');
    button.type = 'button';
    button.id = 'workspaceFilterCompactBtn';
    button.className = 'mini-clear';
    button.setAttribute('aria-controls', 'workspaceFilterBody');
    button.addEventListener('click', toggle);
    row.insertBefore(button, summary);
    update();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', install, { once: true });
  } else {
    install();
  }
})();
