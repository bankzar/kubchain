// Speech → incantation matching.
//   • interim transcripts: exact (substring) matches only — never guess from half a word;
//   • final transcripts:   exact first, then fuzzy matching against the remaining text using a
//                          caller-supplied similarity threshold (0..1, "dynamic" per player);
//   • two different incantations that score (almost) the same on the same words are rejected
//     as ambiguous instead of guessing.

export const TIE_MARGIN = 0.02;
const MIN_FUZZY_LENGTH = 4;
const MAX_GAP_CHARS = 60;

/** Lower-case, NFKC, strip spaces/punctuation/symbols and Thai tone marks (ASR rarely agrees on them). */
export const normalizeSpeech = (text) =>
  String(text ?? '').toLowerCase().normalize('NFKC').replace(/[\s\p{P}\p{S}]/gu, '').replace(/[่-์]/g, '');

/** Edit-distance similarity in 0..1 (1 = identical). */
export function similarity(a, b) {
  if (!a || !b) return 0;
  if (a === b) return 1;
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      next[j] = Math.min(next[j - 1] + 1, previous[j] + 1, previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    previous = next;
  }
  return 1 - previous[b.length] / Math.max(a.length, b.length);
}

export const textSimilarity = (a, b) => similarity(normalizeSpeech(a), normalizeSpeech(b));

/** entries: [{ id, aliases: [string, …] }] */
export function buildSpeechIndex(entries) {
  const aliases = [];
  const seen = new Set();
  for (const entry of entries) {
    for (const raw of entry.aliases || []) {
      const norm = normalizeSpeech(raw);
      if (norm.length < 2) continue;
      const key = `${entry.id}\u0000${norm}`;
      if (seen.has(key)) continue;
      seen.add(key);
      aliases.push({ id: entry.id, raw, norm });
    }
  }
  const fuzzyAliases = aliases.filter((a) => a.norm.length >= MIN_FUZZY_LENGTH);
  const fuzzyLengths = [...new Set(fuzzyAliases.flatMap((a) => [a.norm.length - 1, a.norm.length, a.norm.length + 1]))]
    .filter((n) => n >= MIN_FUZZY_LENGTH).sort((a, b) => a - b);
  return { aliases, fuzzyAliases, fuzzyLengths };
}

const overlaps = (a, b) => a.start < b.end && b.start < a.end;

function exactDetections(norm, index) {
  const found = [];
  for (const alias of index.aliases) {
    let from = 0;
    for (let at = norm.indexOf(alias.norm, from); at >= 0; at = norm.indexOf(alias.norm, from)) {
      found.push({ id: alias.id, alias: alias.raw, start: at, end: at + alias.norm.length, similarity: 1, exact: true });
      from = at + alias.norm.length;
    }
  }
  // Identical span claimed by different incantations → ambiguous, drop it.
  const bySpan = new Map();
  for (const f of found) {
    const key = `${f.start}:${f.end}`;
    if (!bySpan.has(key)) bySpan.set(key, []);
    bySpan.get(key).push(f);
  }
  const unique = [];
  for (const list of bySpan.values()) if (new Set(list.map((f) => f.id)).size === 1) unique.push(list[0]);
  // Longest span wins overlaps ("guardian" beats "guard").
  unique.sort((a, b) => (b.end - b.start) - (a.end - a.start) || a.start - b.start);
  const chosen = [];
  for (const f of unique) if (!chosen.some((c) => overlaps(c, f))) chosen.push(f);
  return chosen.sort((a, b) => a.start - b.start);
}

function wordSpans(text) {
  const spans = [];
  let position = 0;
  for (const word of String(text ?? '').toLowerCase().normalize('NFKC').split(/[\s\p{P}\p{S}]+/u)) {
    const w = normalizeSpeech(word);
    if (!w) continue;
    spans.push({ start: position, end: position + w.length });
    position += w.length;
  }
  return spans;
}

function fuzzyDetections(text, norm, exact, index, threshold) {
  if (!index.fuzzyAliases.length) return [];
  // Gaps = the parts of the transcript not already explained by exact matches.
  const gaps = [];
  let cursor = 0;
  for (const e of exact) { if (e.start > cursor) gaps.push([cursor, e.start]); cursor = e.end; }
  if (cursor < norm.length) gaps.push([cursor, norm.length]);

  const words = wordSpans(text);
  const candidates = new Map();
  const add = (start, end) => {
    if (end - start >= MIN_FUZZY_LENGTH) candidates.set(`${start}:${end}`, { start, end });
  };
  for (const [gs, ge] of gaps) {
    if (ge - gs < MIN_FUZZY_LENGTH) continue;
    const limit = Math.min(ge, gs + MAX_GAP_CHARS);
    add(gs, limit);
    const inside = words.filter((w) => w.start >= gs && w.end <= limit);
    for (let i = 0; i < inside.length; i++) {
      for (let j = i; j < Math.min(inside.length, i + 4); j++) add(inside[i].start, inside[j].end);
    }
    for (const length of index.fuzzyLengths) {
      for (let s = gs; s + length <= limit; s++) add(s, s + length);
    }
  }

  const hits = [];
  for (const { start, end } of candidates.values()) {
    const phrase = norm.slice(start, end);
    for (const alias of index.fuzzyAliases) {
      if (Math.abs(alias.norm.length - phrase.length) / Math.max(alias.norm.length, phrase.length) > 1 - threshold) continue;
      const score = similarity(phrase, alias.norm);
      if (score >= threshold) hits.push({ id: alias.id, alias: alias.raw, start, end, similarity: score, exact: false });
    }
  }

  // Cluster overlapping hits; one verdict per cluster, rejected when two incantations tie.
  hits.sort((a, b) => a.start - b.start || a.end - b.end);
  const clusters = [];
  for (const hit of hits) {
    const cluster = clusters[clusters.length - 1];
    if (cluster && hit.start < cluster.end) { cluster.hits.push(hit); cluster.end = Math.max(cluster.end, hit.end); }
    else clusters.push({ hits: [hit], end: hit.end });
  }
  const result = [];
  for (const cluster of clusters) {
    const bestById = new Map();
    for (const hit of cluster.hits) {
      const current = bestById.get(hit.id);
      if (!current || hit.similarity > current.similarity || (hit.similarity === current.similarity && hit.end - hit.start > current.end - current.start)) bestById.set(hit.id, hit);
    }
    const ranked = [...bestById.values()].sort((a, b) => b.similarity - a.similarity || (b.end - b.start) - (a.end - a.start));
    if (ranked.length > 1 && ranked[0].similarity - ranked[1].similarity < TIE_MARGIN) continue;
    result.push(ranked[0]);
  }
  return result;
}

/**
 * All incantations heard in `text`, in spoken order.
 * @param {{final?:boolean, threshold?:number, interimFuzzy?:boolean}} options  threshold = minimum similarity (0..1) for fuzzy matches.
 */
export function detectSpeech(text, index, { final = false, threshold = 0.8, interimFuzzy = false } = {}) {
  const norm = normalizeSpeech(text);
  if (!norm || !index?.aliases?.length) return [];
  const exact = exactDetections(norm, index);
  const limit = Math.max(0.25, Math.min(1, Number(threshold) || 0.8));
  if (!final) {
    if (!interimFuzzy || norm.length < MIN_FUZZY_LENGTH) return exact;
    const interimLimit = Math.min(0.95, Math.max(limit + 0.08, 0.55));
    return [...exact, ...fuzzyDetections(text, norm, exact, index, interimLimit)].sort((a, b) => a.start - b.start);
  }
  return [...exact, ...fuzzyDetections(text, norm, exact, index, limit)].sort((a, b) => a.start - b.start);
}

/** Best candidate match (exact or closest similarity, even below threshold) for UI gauge telemetry. */
export function bestSpeechCandidate(text, index) {
  const norm = normalizeSpeech(text);
  if (!norm || !index?.aliases?.length) return null;
  const exact = exactDetections(norm, index);
  if (exact.length) {
    const top = [...exact].sort((a, b) => (b.end - b.start) - (a.end - a.start) || a.start - b.start)[0];
    return { id: top.id, alias: top.alias, similarity: 1, exact: true };
  }
  const phrases = new Set([norm.slice(0, MAX_GAP_CHARS)]);
  const words = wordSpans(text);
  for (let i = 0; i < words.length; i++) {
    for (let j = i; j < Math.min(words.length, i + 4); j++) {
      const p = norm.slice(words[i].start, Math.min(words[j].end, words[i].start + MAX_GAP_CHARS));
      if (p) phrases.add(p);
    }
  }
  for (const len of index.fuzzyLengths || []) {
    for (let s = 0; s + len <= Math.min(norm.length, MAX_GAP_CHARS); s++) {
      phrases.add(norm.slice(s, s + len));
    }
  }
  let best = null;
  for (const phrase of phrases) {
    for (const alias of index.aliases) {
      const score = similarity(phrase, alias.norm);
      if (!best || score > best.similarity || (score === best.similarity && alias.norm.length > best.len)) {
        best = { id: alias.id, alias: alias.raw, similarity: score, exact: false, len: alias.norm.length };
      }
    }
  }
  return best && best.similarity > 0 ? { id: best.id, alias: best.alias, similarity: best.similarity, exact: false } : null;
}

/** The single best incantation in `text`, or null. */
export function matchSpeech(text, index, options = {}) {
  const found = detectSpeech(text, index, options);
  if (!found.length) return null;
  return [...found].sort((a, b) => b.similarity - a.similarity || (b.end - b.start) - (a.end - a.start) || a.start - b.start)[0];
}
