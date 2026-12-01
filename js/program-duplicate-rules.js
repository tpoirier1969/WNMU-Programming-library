// Shared duplicate rules for the library editor and standalone Add Program.
function programDuplicateTitleParts(value) {
  const title = String(value ?? '').trim().replace(/\s*\*+\s*$/, '').trim().toLowerCase();
  const match = title.match(/^(.*?)\s+(?:s\s*\.?\s*|season\s+)(\d+)$/i);
  return match ? { title, base: match[1].trim(), season: Number(match[2]) } : { title, base: title, season: null };
}

function programDuplicateMatch(titleValue, nolaValue, program) {
  const incoming = programDuplicateTitleParts(titleValue);
  const existing = programDuplicateTitleParts(program.title);
  // Explicit different seasons are never duplicates, even with identical NOLA.
  if (incoming.season !== null && existing.season !== null && incoming.season !== existing.season) return false;
  const nola = String(nolaValue ?? '').trim().toLowerCase();
  const existingNola = String(program.nola_eidr ?? '').trim().toLowerCase();
  const titleMatch = Boolean(incoming.title && (incoming.title === existing.title ||
    (incoming.season !== null && incoming.season === existing.season && incoming.base === existing.base)));
  const nolaMatch = Boolean(nola && nola === existingNola && !isPlaceholderNola(nola));
  return titleMatch || nolaMatch;
}
