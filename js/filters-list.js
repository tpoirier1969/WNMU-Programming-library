// Filter building, view logic, table rendering, and stats
// Extracted from the former monolithic app.js during the v1.5.10 structural refactor.

function parseLeadingNumber(value) {
  const match = normalizeText(value).match(/\d+/);
  return match ? Number(match[0]) : Number.POSITIVE_INFINITY;
}

function sortLengthValues(values) {
  return [...values].sort((a, b) => {
    const aNum = parseLeadingNumber(a);
    const bNum = parseLeadingNumber(b);
    if (aNum !== bNum) return aNum - bNum;
    return String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: 'base' });
  });
}

function sortCodeValues(values) {
  const priority = ['AM250', 'Y', 'N', 'M', 'YES', 'NO', '?', '13.3'];
  return [...values].sort((a, b) => {
    const aText = normalizeText(a).toUpperCase();
    const bText = normalizeText(b).toUpperCase();
    const aIdx = priority.indexOf(aText);
    const bIdx = priority.indexOf(bText);
    if (aIdx !== -1 || bIdx !== -1) {
      if (aIdx === -1) return 1;
      if (bIdx === -1) return -1;
      return aIdx - bIdx;
    }
    return aText.localeCompare(bText, undefined, { numeric: true, sensitivity: 'base' });
  });
}

function uniqueCodeValues() {
  const normalized = Array.from(new Set(
    state.programs
      .map((p) => normalizeText(p.legacy_code))
      .filter(Boolean)
      .map((value) => value.toUpperCase())
  ));
  return sortCodeValues(normalized);
}


function uniqueLookupFromPrograms(field) {
  const values = field === 'secondary_topic'
    ? Array.from(new Set(state.programs.flatMap((p) => splitMultiValues(p[field]))))
    : Array.from(new Set(state.programs.map((p) => normalizeText(p[field])).filter(Boolean)));
  if (field === 'length_minutes') return sortLengthValues(values);
  return values.sort((a, b) => a.localeCompare(b));
}

function fillDatalist(listEl, items) {
  if (!listEl) return;
  listEl.innerHTML = '';
  for (const item of items) {
    const label = typeof item === 'string' ? item : item.name;
    const option = document.createElement('option');
    option.value = label;
    listEl.append(option);
  }
}


function lookupItemsOrFallback(key, fieldName) {
  const items = state.lookups[key] || [];
  if (items.length) return items;
  return uniqueLookupFromPrograms(fieldName).map((name, index) => ({ name, sort_order: index + 1 }));
}

function fillSelect(selectEl, items, includeBlank = true) {
  const currentValues = selectEl.multiple ? selectedValues(selectEl) : [selectEl.value];
  selectEl.innerHTML = '';
  if (includeBlank) {
    selectEl.append(new Option('', ''));
  }
  for (const item of items) {
    const label = typeof item === 'string' ? item : item.name;
    const option = new Option(label, label);
    if (currentValues.includes(label)) option.selected = true;
    selectEl.add(option);
  }
  if (!selectEl.multiple && [...selectEl.options].some((opt) => opt.value === currentValues[0])) {
    selectEl.value = currentValues[0];
  }
}

function mergeOptionLabels(preferredValues, items) {
  const merged = [];
  const seen = new Set();
  [...preferredValues, ...items.map((item) => (typeof item === 'string' ? item : item.name))].forEach((label) => {
    const value = normalizeText(label);
    if (!value) return;
    const key = value.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    merged.push(value);
  });
  return merged;
}

function renderEditorSecondaryTopicSuggestions() {
  const form = els.programForm;
  const list = els.secondaryTopicList;
  if (!form || !list) return;
  const topic = normalizeLower(form.elements.topic?.value);
  const matching = new Map();
  if (topic) {
    (state.lookups.secondary_topic_assignments || []).forEach((entry) => {
      if (normalizeLower(entry.main_topic) === topic) {
        matching.set(normalizeLower(entry.secondary_topic), entry.secondary_topic);
      }
    });
    // Include assignments visible in the loaded library, including recently
    // saved programs that may not yet have been synchronized to the mapping table.
    state.programs.forEach((program) => {
      if (normalizeLower(program.topic) !== topic) return;
      splitMultiValues(program.secondary_topic).forEach((name) => {
        if (!matching.has(normalizeLower(name))) matching.set(normalizeLower(name), name);
      });
    });
  }
  fillDatalist(list, [...matching.values()].sort((a, b) =>
    a.localeCompare(b, undefined, { sensitivity: 'base' })));
}

async function persistSecondaryTopicAssociations(mainTopic, secondaryValues) {
  const topic = normalizeText(mainTopic);
  const values = splitMultiValues(secondaryValues);
  if (!topic || !values.length) return;
  const assignments = state.lookups.secondary_topic_assignments || [];
  const pending = values.filter((name) => !assignments.some((item) =>
    normalizeLower(item.main_topic) === normalizeLower(topic) &&
    normalizeLower(item.secondary_topic) === normalizeLower(name)));
  if (!pending.length) return;

  const { error } = await state.supabase
    .from('secondary_topic_assignments')
    .upsert(pending.map((name) => ({ main_topic: topic, secondary_topic: name })),
      { onConflict: 'main_topic,secondary_topic', ignoreDuplicates: true });
  if (error) throw error;
  pending.forEach((name) => {
    assignments.push({ main_topic: topic, secondary_topic: name });
    ensureLookupValue('secondary_topics', name);
  });
  state.lookups.secondary_topic_assignments = assignments;
  renderEditorSecondaryTopicSuggestions();
}

async function addNewEditorSecondaryTopic() {
  if (!canEdit()) return;
  const form = els.programForm;
  const mainTopic = normalizeText(form?.elements?.topic?.value);
  if (!mainTopic) {
    window.alert('Choose a Main Topic before adding a Secondary Topic.');
    form?.elements?.topic?.focus();
    return;
  }
  const typed = window.prompt(`New Secondary Topic for "${mainTopic}":`);
  if (typed === null) return;
  const name = normalizeText(typed);
  if (!name || /[,;|]/.test(name)) {
    window.alert('Enter one Secondary Topic name without commas, semicolons, or vertical bars.');
    return;
  }
  const button = document.getElementById('addSecondaryTopicBtn');
  if (button) button.disabled = true;
  try {
    await persistSecondaryTopicAssociations(mainTopic, name);
    const input = form.elements.secondary_topic;
    const selected = splitMultiValues(input.value);
    if (!selected.some((value) => normalizeLower(value) === normalizeLower(name))) {
      input.value = [...selected, name].join(', ');
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
    }
    input.focus();
  } catch (error) {
    console.error('Could not save Secondary Topic:', error);
    window.alert(`Could not save Secondary Topic: ${error.message || error}`);
  } finally {
    if (button) button.disabled = false;
  }
}

document.addEventListener('change', (event) => {
  if (event.target === els.programForm?.elements?.topic) renderEditorSecondaryTopicSuggestions();
});
document.addEventListener('focusin', (event) => {
  if (event.target === els.programForm?.elements?.secondary_topic) renderEditorSecondaryTopicSuggestions();
});
document.addEventListener('click', (event) => {
  if (event.target?.closest?.('#addSecondaryTopicBtn')) void addNewEditorSecondaryTopic();
});

function renderFilters() {
  fillSelect(els.topicFilter, lookupItemsOrFallback('topics', 'topic'), false);
  fillSelect(els.secondaryTopicFilter, lookupItemsOrFallback('secondary_topics', 'secondary_topic'), false);
  fillSelect(els.distributorFilter, lookupItemsOrFallback('distributors', 'distributor'));
  fillSelect(els.programTypeFilter, lookupItemsOrFallback('program_types', 'program_type'));
  fillSelect(els.lengthFilter, sortLengthValues(uniqueLookupFromPrograms('length_minutes')), false);
  fillSelect(els.codeFilter, uniqueCodeValues(), false);

  const form = els.programForm;
  fillSelect(form.elements.program_type, lookupItemsOrFallback('program_types', 'program_type'));
  fillSelect(form.elements.topic, lookupItemsOrFallback('topics', 'topic'));
  renderEditorSecondaryTopicSuggestions();
  fillDatalist(els.distributorList, lookupItemsOrFallback('distributors', 'distributor'));
  fillSelect(form.elements.package_type, mergeOptionLabels([DEFAULT_NEW_PROGRAM_VALUES.package_type], lookupItemsOrFallback('package_types', 'package_type')));
  fillSelect(form.elements.server_tape, mergeOptionLabels(CURATED_SOURCE_OPTIONS, lookupItemsOrFallback('server_locations', 'server_tape')));
}

function snapshotViewState() {
  return {
    searchInput: els.searchInput.value,
    searchFieldSelect: els.searchFieldSelect.value,
    codeFilter: selectedValues(els.codeFilter),
    topicFilter: selectedValues(els.topicFilter),
    secondaryTopicFilter: selectedValues(els.secondaryTopicFilter),
    regionFilter: selectedValues(els.regionFilter),
    lengthFilter: selectedValues(els.lengthFilter),
    distributorFilter: els.distributorFilter.value,
    programTypeFilter: els.programTypeFilter.value,
    statusFilter: els.statusFilter.value,
    ratingFilter: els.ratingFilter?.value || '',
    simulcastFilter: els.simulcastFilter?.value || '',
    rightsWindowStartFilter: els.rightsWindowStartFilter?.value || '',
    rightsWindowEndFilter: els.rightsWindowEndFilter?.value || '',
    currentView: state.currentView
  };
}

function sameViewState(a, b) {
  return JSON.stringify(a || {}) === JSON.stringify(b || {});
}

function rememberViewState() {
  const current = snapshotViewState();
  if (sameViewState(current, state.lastAppliedViewState)) return;
  if (state.lastAppliedViewState) state.viewHistory.push(JSON.parse(JSON.stringify(state.lastAppliedViewState)));
  if (state.viewHistory.length > 20) state.viewHistory.shift();
  state.lastAppliedViewState = current;
  syncUndoButton();
}

function applySnapshot(snapshot) {
  if (!snapshot) return;
  els.searchInput.value = snapshot.searchInput || '';
  els.searchFieldSelect.value = snapshot.searchFieldSelect || '';
  setMultiSelectValues(els.codeFilter, snapshot.codeFilter || []);
  setMultiSelectValues(els.topicFilter, snapshot.topicFilter || []);
  setMultiSelectValues(els.secondaryTopicFilter, snapshot.secondaryTopicFilter || []);
  setMultiSelectValues(els.regionFilter, snapshot.regionFilter || []);
  setMultiSelectValues(els.lengthFilter, snapshot.lengthFilter || []);
  els.distributorFilter.value = snapshot.distributorFilter || '';
  els.programTypeFilter.value = snapshot.programTypeFilter || '';
  els.statusFilter.value = snapshot.statusFilter === 'expired' ? '' : (snapshot.statusFilter || '');
  if (els.ratingFilter) els.ratingFilter.value = snapshot.ratingFilter || '';
  if (els.simulcastFilter) els.simulcastFilter.value = snapshot.simulcastFilter || '';
  if (els.rightsWindowStartFilter) els.rightsWindowStartFilter.value = snapshot.rightsWindowStartFilter || '';
  if (els.rightsWindowEndFilter) els.rightsWindowEndFilter.value = snapshot.rightsWindowEndFilter || '';
  state.currentView = snapshot.currentView === 'expired' ? 'archived' : (snapshot.currentView || 'all');
  syncQuickViewState();
  renderTable();
  state.lastAppliedViewState = snapshotViewState();
  syncUndoButton();
  setStatus(`${activePrograms().length.toLocaleString()} matching programs.`);
}

function undoViewState() {
  const snapshot = state.viewHistory.pop();
  if (!snapshot) return;
  applySnapshot(snapshot);
}

function syncUndoButton() {
  if (!els.undoViewBtn) return;
  els.undoViewBtn.classList.toggle('hidden', !state.viewHistory.length);
}

function setMultiSelectValues(selectEl, values) {
  const set = new Set(values || []);
  Array.from(selectEl.options).forEach((opt) => { opt.selected = set.has(opt.value); });
}

function viewIncludesArchived(view) {
  return new Set(['archived', 'ending_soon', 'expired']).has(view);
}

function programsInCurrentViewPool() {
  const cacheKey = `${state.currentView}|${state.programs.length}`;
  if (state.poolCacheKey === cacheKey && Array.isArray(state.poolProgramIds)) return state.poolProgramIds;

  let items = state.programs;
  if (state.currentView === 'archived') {
    items = items.filter((item) => item.is_archived);
  } else {
    items = items.filter((item) => !item.is_archived);
    if (state.currentView && state.currentView !== 'all') items = items.filter((item) => matchesView(item, state.currentView));
  }

  state.poolCacheKey = cacheKey;
  state.poolProgramIds = items;
  return items;
}

function selectedValues(selectEl) {
  return Array.from(selectEl.selectedOptions || []).map((opt) => opt.value).filter(Boolean);
}

function clearMultiSelect(selectEl) {
  Array.from(selectEl.options).forEach((opt) => { opt.selected = false; });
}

function resetFilters() {
  rememberViewState();
  els.searchInput.value = '';
  els.searchFieldSelect.value = '';
  clearMultiSelect(els.codeFilter);
  clearMultiSelect(els.topicFilter);
  clearMultiSelect(els.secondaryTopicFilter);
  clearMultiSelect(els.regionFilter);
  clearMultiSelect(els.lengthFilter);
  els.distributorFilter.value = '';
  els.programTypeFilter.value = '';
  els.statusFilter.value = '';
  if (els.ratingFilter) els.ratingFilter.value = '';
  if (els.simulcastFilter) els.simulcastFilter.value = '';
  if (els.rightsWindowStartFilter) els.rightsWindowStartFilter.value = '';
  if (els.rightsWindowEndFilter) els.rightsWindowEndFilter.value = '';
  state.currentView = 'all';
  syncQuickViewState();
  renderTable();
  state.lastAppliedViewState = snapshotViewState();
  syncUndoButton();
  setStatus(`${activePrograms().length.toLocaleString()} matching programs.`);
}


function programRightsCoverDateRange(program, startIso, endIso) {
  const start = normalizeIsoDate(startIso);
  const end = normalizeIsoDate(endIso);
  if (!start && !end) return true;
  const rangeStart = start || end;
  const rangeEnd = end || start;
  const rightsBegin = normalizeIsoDate(program?.rights_begin);
  const rightsEnd = normalizeIsoDate(program?.rights_end);
  if (!rightsBegin || !rightsEnd) return false;
  return rightsBegin <= rangeStart && rightsEnd >= rangeEnd;
}

function activePrograms() {
  const search = effectiveProgramSearchValue();
  const searchField = els.searchFieldSelect.value;
  const codes = selectedValues(els.codeFilter).map((value) => normalizeText(value).toUpperCase()).sort().join('|');
  const topics = selectedValues(els.topicFilter).sort().join('|');
  const secondaryTopics = selectedValues(els.secondaryTopicFilter).sort().join('|');
  const regions = selectedValues(els.regionFilter).sort().join('|');
  const lengths = selectedValues(els.lengthFilter).sort().join('|');
  const distributor = els.distributorFilter.value;
  const programType = els.programTypeFilter.value;
  const status = els.statusFilter.value;
  const ratingFilter = els.ratingFilter?.value || '';
  const simulcastFilter = els.simulcastFilter?.value || '';
  const rightsWindowStart = els.rightsWindowStartFilter?.value || '';
  const rightsWindowEnd = els.rightsWindowEndFilter?.value || '';
  const cacheKey = [
    state.currentView,
    state.programs.length,
    search,
    searchField,
    codes,
    topics,
    secondaryTopics,
    regions,
    String(state.regionDataRevision || 0),
    lengths,
    distributor,
    programType,
    status,
    ratingFilter,
    simulcastFilter,
    rightsWindowStart,
    rightsWindowEnd
  ].join('||');

  if (state.filteredCacheKey === cacheKey && Array.isArray(state.filteredProgramIds)) return state.filteredProgramIds;

  const codeSet = new Set(codes ? codes.split('|') : []);
  const topicSet = new Set(topics ? topics.split('|') : []);
  const secondarySet = new Set(secondaryTopics ? secondaryTopics.split('|') : []);
  const regionSet = new Set(regions ? regions.split('|') : []);
  const lengthSet = new Set(lengths ? lengths.split('|') : []);

  const items = programsInCurrentViewPool().filter((item) => {
    const derived = getProgramDerived(item);
    if (search) {
      const haystack = searchField ? (derived.searchByField[searchField] ?? normalizeLower(item?.[searchField])) : derived.searchAll;
      if (!haystack.includes(search)) return false;
    }
    if (codeSet.size && !codeSet.has(derived.legacyCode)) return false;
    if (topicSet.size && !derived.topicValues.some((topic) => topicSet.has(topic))) return false;
    if (secondarySet.size && !derived.secondaryTopicValues.some((topic) => secondarySet.has(topic))) return false;
    if (regionSet.size && !(window.WNMUProgramRegions?.tagsFor?.(item) || []).some((tag) => regionSet.has(tag))) return false;
    if (lengthSet.size && !lengthSet.has(derived.lengthValue)) return false;
    if (distributor && item.distributor !== distributor) return false;
    if (programType && item.program_type !== programType) return false;
    if (status && status !== 'expired' && !matchesView(item, status)) return false;
    if (simulcastFilter === 'yes' && item.simulcast_granted !== true) return false;
    if (simulcastFilter === 'no' && item.simulcast_granted !== false) return false;
    if (simulcastFilter === 'unknown' && item.simulcast_granted != null) return false;
    if (ratingFilter) {
      const rating = getProgramRating(item);
      switch (ratingFilter) {
        case 'unrated':
          if (rating != null) return false;
          break;
        case '4plus':
          if (!(rating != null && rating >= 4)) return false;
          break;
        case '3plus':
          if (!(rating != null && rating >= 3)) return false;
          break;
        default: {
          const exact = normalizeRating(ratingFilter);
          if (!(exact != null && rating === exact)) return false;
        }
      }
    }
    if ((rightsWindowStart || rightsWindowEnd) && !programRightsCoverDateRange(item, rightsWindowStart, rightsWindowEnd)) return false;
    return true;
  });

  state.filteredCacheKey = cacheKey;
  state.filteredProgramIds = items;
  return items;
}

function matchesView(program, view) {
  const flags = computeFlags(program);
  const derived = getProgramDerived(program);
  switch (view) {
    case 'all':
      return true;
    case 'active':
      return !program.is_archived;
    case 'archived':
      return program.is_archived;
    case 'offers_review':
      return program.offer_review_pending === true;
    case 'needs_apt_check':
      return flags.needsAptCheck;
    case 'ending_soon':
      return flags.rightsStatus === 'Ending soon';
    case 'expired':
      return false;
    case 'new_to_13_1':
      return flags.newTo131;
    case 'new_to_13_3':
      return flags.newTo133;
    case 'archive_candidate':
      return flags.archiveCandidate;
    case 'no_end_date':
      return flags.rightsStatus === 'No end date';
    case 'missing_rights':
      return flags.missingRights;
    case 'missing_info':
      return !derived.notesLower || !derived.searchByField.topic || !derived.lengthValue || !derived.programType || !derived.searchByField.aired_13_1 || !derived.searchByField.aired_13_3 || !derived.searchByField.distributor;
    case 'michigan':
      return derived.searchAll.includes('michigan');
    case 'evergreens':
      return derived.searchByField.package_type === 'hdever';
    default:
      return true;
  }
}

function hashTopicName(topicName) {
  const text = normalizeText(topicName);
  let hash = 0;
  for (let index = 0; index < text.length; index += 1) {
    hash = ((hash << 5) - hash) + text.charCodeAt(index);
    hash |= 0;
  }
  return Math.abs(hash);
}

function fallbackTopicPalette(topicName) {
  const palette = [
    { bg: '#dbeafe', fg: '#163b6d', border: '#9ec5fe' },
    { bg: '#dcfce7', fg: '#166534', border: '#86efac' },
    { bg: '#fef3c7', fg: '#92400e', border: '#fcd34d' },
    { bg: '#fae8ff', fg: '#7e22ce', border: '#d8b4fe' },
    { bg: '#fee2e2', fg: '#991b1b', border: '#fca5a5' },
    { bg: '#e0f2fe', fg: '#075985', border: '#7dd3fc' },
    { bg: '#ede9fe', fg: '#5b21b6', border: '#c4b5fd' },
    { bg: '#fce7f3', fg: '#9d174d', border: '#f9a8d4' },
    { bg: '#ecfccb', fg: '#3f6212', border: '#bef264' },
    { bg: '#ffe4e6', fg: '#9f1239', border: '#fda4af' },
    { bg: '#e0f7fa', fg: '#155e75', border: '#67e8f9' },
    { bg: '#fef9c3', fg: '#854d0e', border: '#fde047' }
  ];
  return palette[hashTopicName(topicName) % palette.length];
}

function topicColorInfo(topicName) {
  const requested = normalizeText(topicName);
  const topic = state.lookups.topics.find((item) => item.name === requested);
  const colorHex = normalizeText(topic?.color_hex || '');
  if (/^#[0-9a-f]{6}$/i.test(colorHex)) {
    return { bg: colorHex, fg: '#1f2e39', border: 'rgba(31, 46, 57, .12)' };
  }
  return fallbackTopicPalette(requested);
}

function topicChipMarkup(topicName, extraClass = '') {
  const topic = normalizeText(topicName);
  if (!topic) return '';
  const colors = topicColorInfo(topic);
  return `<span class="topic-chip${extraClass ? ` ${extraClass}` : ''}" style="background:${colors.bg}; color:${colors.fg}; border-color:${colors.border}">${escapeHtml(topic)}</span>`;
}

function badgesFor(program) {
  const flags = computeFlags(program);
  const badges = [];

  if (flags.needsAptCheck) badges.push({ label: 'APT check', cls: 'danger' });
  if (flags.rightsStatus === 'Ending soon') badges.push({ label: `Ends in ${flags.daysLeft}d`, cls: 'warn' });
  if (flags.rightsStatus === 'Expired') badges.push({ label: 'Expired', cls: 'danger' });
  if (flags.missingRights) badges.push({ label: 'Missing rights', cls: 'warn' });
  if (flags.newTo131) badges.push({ label: 'New to 13.1', cls: 'info' });
  if (flags.newTo133) badges.push({ label: 'New to 13.3', cls: 'info' });
  if (program.is_archived) badges.push({ label: 'Archived', cls: 'good' });
  return badges;
}

function formatAiringTime(value) {
  const text = normalizeText(value);
  if (!text) return '';
  const match = text.match(/^(\d{1,2})(?:[:\s](\d{2}))?(?::\d{2})?\s*([ap]m)?$/i);
  if (!match) return text;
  let hours = Number(match[1]);
  const minutes = match[2] || '00';
  const meridiem = match[3] ? match[3].toLowerCase() : '';
  if (meridiem === 'pm' && hours < 12) hours += 12;
  if (meridiem === 'am' && hours === 12) hours = 0;
  if (hours > 23) return text;
  return `${String(hours).padStart(2, '0')}:${minutes}`;
}

function formatAiringEntry(entry) {
  const text = normalizeText(entry);
  if (!text) return '';
  const dateMatch = text.match(/^(\d{1,2}[\/-]\d{1,2}[\/-]\d{2,4})\s*(.*)$/);
  if (!dateMatch) return text;
  const datePart = dateMatch[1].replace(/-/g, '/');
  const rest = normalizeText(dateMatch[2]);
  if (!rest) return datePart;
  const timeMatch = rest.match(/^(\d{1,2}(?:[:\s]\d{2})?(?::\d{2})?\s*(?:[ap]m)?)\s*(.*)$/i);
  if (!timeMatch) return `${datePart} ${rest}`;
  const timePart = formatAiringTime(timeMatch[1]);
  const trailing = normalizeText(timeMatch[2]);
  return [datePart, timePart, trailing].filter(Boolean).join(' ');
}

function formatAiringSegments(value) {
  const text = normalizeText(value);
  if (!text) return '';
  const normalized = text
    .replace(/\r/g, '')
    .replace(/\n+/g, ';')
    .replace(/\s*;\s*/g, ';')
    .replace(/,\s*(?=\d{1,2}[\/-]\d{1,2}[\/-]\d{2,4})/g, ';');
  const rawParts = normalized.split(';').map((part) => normalizeText(part)).filter(Boolean);
  const parts = rawParts.length ? rawParts : [text];
  return parts.map((part) => `<div class="airing-item">${escapeHtml(formatAiringEntry(part))}</div>`).join('');
}

function formatRightsWindow(program) {
  const begin = formatDate(program.rights_begin);
  const end = formatDate(program.rights_end);
  return `
    <div class="rights-stack">
      <div><span class="rights-label">Begin</span> <span>${begin || '—'}</span></div>
      <div><span class="rights-label">End</span> <span>${end || '—'}</span></div>
    </div>
  `;
}

function isSeriesProgram(program) {
  const value = normalizeLower(program?.program_type);
  return value.includes('series');
}

function extractEpisodeCount(program) {
  const raw = normalizeText(program?.episode_season);
  if (!raw) return null;

  const slashMatch = raw.match(/\/\s*(\d{1,4})\b/);
  if (slashMatch) return Number(slashMatch[1]);

  const epsMatch = raw.match(/\b(\d{1,4})\s*(?:eps?|episodes?)\b/i);
  if (epsMatch) return Number(epsMatch[1]);

  if (isSeriesProgram(program) && /^\d{1,4}$/.test(raw)) return Number(raw);

  return null;
}

function formatSeriesCountBadge(program) {
  if (!isSeriesProgram(program)) return '';
  const count = extractEpisodeCount(program);
  if (!Number.isFinite(count) || count <= 0) return '';
  return `<span class="series-count-pill" title="${count} episode${count === 1 ? '' : 's'}">${count} ep${count === 1 ? '' : 's'}</span>`;
}

function formatEpisodeTagBadge(program) {
  if (isSeriesProgram(program)) return '';
  const raw = normalizeText(program?.episode_season);
  if (!raw) return '';
  const cleaned = raw.replace(/\s+/g, ' ').trim();
  return `<span class="episode-tag-pill" title="Season / episode">${escapeHtml(cleaned)}</span>`;
}

function renderRatingStarsMarkup(program, options = {}) {
  const current = getProgramRating(program);
  const editable = Boolean(options.editable);
  const programId = program?.id ?? '';
  const label = current ? `${current} out of 5 stars` : 'Not rated';
  const stars = Array.from({ length: 5 }, (_, index) => {
    const value = index + 1;
    const filled = current != null && value <= current;
    if (!editable) return `<span class="star-rating-btn static${filled ? ' filled' : ''}" aria-hidden="true">★</span>`;
    return `<button type="button" class="star-rating-btn${filled ? ' filled' : ''}${current === value ? ' anchor' : ''}" data-inline-rating-value="${value}" data-inline-rating-program="${programId}" aria-label="${value} star${value === 1 ? '' : 's'}" aria-pressed="${current === value ? 'true' : 'false'}">★</button>`;
  }).join('');
  return `<div class="program-rating-row${editable ? ' editable' : ' readonly'}" data-inline-rating-editor="${programId}" aria-label="${escapeHtml(label)}" title="${escapeHtml(label)}"><div class="star-rating inline-star-rating">${stars}</div>${current ? `<span class="rating-text">${current}/5</span>` : ''}</div>`;
}

function renderInlineAiringEditor(program) {
  if (!canEdit()) return '';
  const isOpen = String(state.inlineAiringEditorId || '') === String(program.id);
  const toggleLabel = isOpen ? 'Hide air dates' : 'Quick air dates';
  return `
    <div class="program-inline-tools">
      <button type="button" class="inline-airing-toggle-btn" data-inline-airing-toggle="${program.id}" aria-expanded="${isOpen ? 'true' : 'false'}">${toggleLabel}</button>
    </div>
    ${isOpen ? `
      <div class="inline-airing-editor" data-inline-airing-editor="${program.id}">
        <label class="inline-airing-field">
          <span class="inline-airing-label">Aired on 13.1</span>
          <input
            type="text"
            class="inline-airing-input"
            data-inline-airing-field="aired_13_1"
            value="${escapeHtml(normalizeText(program.aired_13_1))}"
            placeholder="Add 13.1 date(s)"
            aria-label="Aired on 13.1"
          />
        </label>
        <label class="inline-airing-field">
          <span class="inline-airing-label">Aired on 13.3</span>
          <input
            type="text"
            class="inline-airing-input"
            data-inline-airing-field="aired_13_3"
            value="${escapeHtml(normalizeText(program.aired_13_3))}"
            placeholder="Add 13.3 date(s)"
            aria-label="Aired on 13.3"
          />
        </label>
        <button type="button" class="inline-airing-save-btn" data-inline-airing-save="${program.id}">Save</button>
      </div>
    ` : ''}
  `;
}

function formatDetailsCell(program) {
  const topics = splitMultiValues(program.topic);
  const secondaryTopics = splitMultiValues(program.secondary_topic);
  const topicMarkup = topics.length
    ? `<div class="topic-chip-wrap">${topics.map((topic) => topicChipMarkup(topic)).join('')}</div>`
    : '<span class="meta-muted">No topic</span>';
  const secondaryMarkup = secondaryTopics.length
    ? `<div class="secondary-topic-wrap">${secondaryTopics.map((topic) => topicChipMarkup(topic, 'secondary')).join('')}</div>`
    : '';
  const metaBits = [program.length_minutes, program.program_type].filter(Boolean).map(escapeHtml);
  const metaMarkup = metaBits.length ? `<div class="details-meta">${metaBits.join(' · ')}</div>` : '<div class="details-meta meta-muted">—</div>';
  return `<div class="details-stack">${topicMarkup}${secondaryMarkup}${metaMarkup}</div>`;
}

async function handleCopyNote(programId, triggerButton) {
  const item = state.programs.find((program) => String(program.id) === String(programId));
  const noteText = item?.notes || '';
  try {
    await navigator.clipboard.writeText(noteText);
    if (triggerButton) {
      const original = triggerButton.textContent;
      triggerButton.textContent = 'Copied';
      setTimeout(() => { triggerButton.textContent = original; }, 1200);
    }
  } catch {
    alert('Clipboard copy failed.');
  }
}

const PROGRAM_SEARCH_MIN_CHARACTERS = 4;
const PROGRAM_SEARCH_IDLE_MS = 667;

function effectiveProgramSearchValue() {
  const value = normalizeLower(els.searchInput?.value || '');
  return value.length >= PROGRAM_SEARCH_MIN_CHARACTERS ? value : '';
}

function flushSearchUpdate() {
  if (state.searchDebounceTimer) {
    clearTimeout(state.searchDebounceTimer);
    state.searchDebounceTimer = null;
  }
  updateQueryStatus();
}

function scheduleSearchUpdate() {
  if (state.searchDebounceTimer) clearTimeout(state.searchDebounceTimer);
  state.searchDebounceTimer = setTimeout(() => {
    state.searchDebounceTimer = null;
    updateQueryStatus();
  }, PROGRAM_SEARCH_IDLE_MS);
}

const VIRTUAL_ROW_OVERSCAN = 12;
const VIRTUAL_ROW_MIN_WINDOW = 48;
const VIRTUAL_ROW_ESTIMATED_HEIGHT = 104;
const PROGRAM_TABLE_COLUMN_COUNT = 9;

const virtualProgramTable = {
  items: [],
  key: '',
  start: -1,
  end: -1,
  frame: null,
  scroller: null
};

function programRowMarkup(item) {
  const badges = badgesFor(item).map((b) => `<span class="badge ${b.cls}">${b.label}</span>`).join('');
  const selectedClass = item.id === state.selectedId ? 'selected' : '';
  const archivedClass = item.is_archived ? 'archived-row' : '';
  return `
      <tr data-id="${item.id}" class="virtual-program-row ${selectedClass} ${archivedClass}">
        <td>
          <button type="button" class="program-title-button" data-open-program="${item.id}"><span class="program-title">${escapeHtml(item.title || '')}</span></button>
          <div class="program-sub">${item.legacy_code ? `<span class="code-pill">${escapeHtml(item.legacy_code)}</span>` : ''}${item.nola_eidr ? `<span class="program-meta">${escapeHtml(item.nola_eidr)}</span>` : ''}${formatEpisodeTagBadge(item)}${formatSeriesCountBadge(item)}</div>
          ${renderRatingStarsMarkup(item, { editable: canEdit() })}
          ${renderInlineAiringEditor(item)}
        </td>
        <td>
          <div class="notes-cell">
            <div class="notes-text">${escapeHtml(item.notes || '')}</div>
            <button type="button" class="copy-note-btn" data-copy-note="${item.id}">Copy</button>
          </div>
        </td>
        <td>${formatDetailsCell(item)}</td>
        <td><div class="airing-stack">${formatAiringSegments(item.aired_13_1)}</div></td>
        <td><div class="airing-stack">${formatAiringSegments(item.aired_13_3)}</div></td>
        <td class="type-cell">${escapeHtml(item.package_type || '')}</td>
        <td>${formatRightsWindow(item)}</td>
        <td>${escapeHtml(item.distributor || '')}</td>
        <td><div class="badges">${badges}</div></td>
      </tr>
    `;
}

function virtualSpacerMarkup(height, position) {
  const safeHeight = Math.max(0, Math.round(height));
  if (!safeHeight) return '';
  return `<tr class="virtual-row-spacer virtual-row-spacer-${position}" aria-hidden="true"><td colspan="${PROGRAM_TABLE_COLUMN_COUNT}" style="height:${safeHeight}px;padding:0;border:0;line-height:0;font-size:0"></td></tr>`;
}

function getProgramTableScroller() {
  if (virtualProgramTable.scroller?.isConnected) return virtualProgramTable.scroller;
  virtualProgramTable.scroller = els.tableBody?.closest('.table-wrap') || null;
  return virtualProgramTable.scroller;
}

function renderVirtualProgramWindow(force = false) {
  if (state.programTitlePointerDown) { state.deferredProgramWindowRender = true; return; }
  const items = virtualProgramTable.items;
  const total = items.length;
  const scroller = getProgramTableScroller();
  if (!els.tableBody || !scroller) return;
  if (!total) {
    els.tableBody.innerHTML = '';
    virtualProgramTable.start = 0;
    virtualProgramTable.end = 0;
    return;
  }

  const viewportHeight = Math.max(VIRTUAL_ROW_ESTIMATED_HEIGHT, scroller.clientHeight || window.innerHeight || 800);
  const visibleRows = Math.max(1, Math.ceil(viewportHeight / VIRTUAL_ROW_ESTIMATED_HEIGHT));
  const windowSize = Math.max(VIRTUAL_ROW_MIN_WINDOW, visibleRows + (VIRTUAL_ROW_OVERSCAN * 2));
  const maxStart = Math.max(0, total - windowSize);
  const requestedStart = Math.floor(Math.max(0, scroller.scrollTop) / VIRTUAL_ROW_ESTIMATED_HEIGHT) - VIRTUAL_ROW_OVERSCAN;
  const start = Math.max(0, Math.min(maxStart, requestedStart));
  const end = Math.min(total, start + windowSize);

  if (!force && start === virtualProgramTable.start && end === virtualProgramTable.end) return;
  virtualProgramTable.start = start;
  virtualProgramTable.end = end;

  const topHeight = start * VIRTUAL_ROW_ESTIMATED_HEIGHT;
  const bottomHeight = Math.max(0, (total - end) * VIRTUAL_ROW_ESTIMATED_HEIGHT);
  els.tableBody.innerHTML = `${virtualSpacerMarkup(topHeight, 'top')}${items.slice(start, end).map(programRowMarkup).join('')}${virtualSpacerMarkup(bottomHeight, 'bottom')}`;
  setSelectedRowHighlight(state.selectedId);
}

function scheduleVirtualProgramWindow() {
  if (virtualProgramTable.frame != null) return;
  virtualProgramTable.frame = window.requestAnimationFrame(() => {
    virtualProgramTable.frame = null;
    renderVirtualProgramWindow(false);
  });
}

function ensureVirtualProgramScrollOwner() {
  const scroller = getProgramTableScroller();
  if (!scroller || scroller.dataset.virtualProgramRowsBound === '1') return;
  scroller.dataset.virtualProgramRowsBound = '1';
  scroller.addEventListener('scroll', scheduleVirtualProgramWindow, { passive: true });
  window.addEventListener('resize', scheduleVirtualProgramWindow, { passive: true });
}

function renderTable() {
  const allItems = sortProgramsForDisplay(activePrograms());
  const poolCount = programsInCurrentViewPool().length;
  const scroller = getProgramTableScroller();
  const virtualKey = `${state.filteredCacheKey}|${state.currentSort?.field || 'title'}|${state.currentSort?.direction || 'asc'}|${allItems.length}`;
  const dataChanged = virtualKey !== virtualProgramTable.key;

  virtualProgramTable.items = allItems;
  virtualProgramTable.key = virtualKey;
  if (dataChanged && scroller) scroller.scrollTop = 0;
  if (dataChanged) {
    virtualProgramTable.start = -1;
    virtualProgramTable.end = -1;
  }

  updateListSummary(allItems.length, poolCount, allItems.length);
  renderSortHeaders();
  ensureVirtualProgramScrollOwner();
  renderVirtualProgramWindow(true);
}

function renderStats() {
  const flags = state.programs.map((program) => ({ program, flags: computeFlags(program) }));
  const activeFlags = flags.filter((x) => !x.program.is_archived);
  els.statApt.textContent = activeFlags.filter((x) => x.flags.needsAptCheck).length.toLocaleString();
  els.statEnding.textContent = activeFlags.filter((x) => x.flags.rightsStatus === 'Ending soon').length.toLocaleString();
  els.statMissingRights.textContent = activeFlags.filter((x) => x.flags.missingRights).length.toLocaleString();
  els.statArchived.textContent = state.programs.filter((item) => item.is_archived).length.toLocaleString();
  const reviewCount = document.getElementById('statOffersReview');
  if (reviewCount) reviewCount.textContent = activeFlags.filter(({program}) => program.offer_review_pending === true).length.toLocaleString();
  syncQuickViewState();
}

function syncQuickViewState() {
  document.querySelectorAll('#quickStrip [data-view]').forEach((card) => card.classList.toggle('active', card.dataset.view === state.currentView));
}

