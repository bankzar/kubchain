// ไสยเวทย์ (SAIYAVET) — content safety filter.
//
// Competition Clause 2(d): the product must contain ZERO third-party anime / novel IP
// and ZERO religious or ethnic defamation. Every AI output (Tencent TokenHub) and every
// free-text player input that reaches the AI or the chain passes through this module.
//
// The blocklist below exists ONLY so the filter can detect and reject those terms.
// None of these words are used anywhere in game content.

const ZERO_WIDTH = /[​-‍⁠﻿­]/g;
const LEET = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '@': 'a', '$': 's' };

/** Latin-script terms are matched against a compact, letters-only, de-leeted form. */
const LATIN_TERMS = {
  'ip-ninja-anime': [
    'naruto', 'uzumaki', 'sasuke', 'uchiha', 'kakashi', 'hatake', 'itachi', 'madara',
    'hokage', 'konoha', 'akatsuki', 'sharingan', 'rinnegan', 'byakugan', 'rasengan',
    'chidori', 'kagebunshin', 'shadowclonejutsu', 'jutsu', 'hinata', 'jiraiya',
    'orochimaru', 'kurama', 'ninetails', 'hiddenleaf', 'shinobi', 'bijuu',
  ],
  'ip-wizard-novel': [
    'harrypotter', 'hogwarts', 'voldemort', 'dumbledore', 'hermione', 'weasley',
    'gryffindor', 'slytherin', 'hufflepuff', 'ravenclaw', 'muggle', 'quidditch',
    'expelliarmus', 'avadakedavra', 'wingardium', 'leviosa', 'horcrux', 'expectopatronum',
    'snape', 'hagrid', 'deatheater', 'diagonalley', 'azkaban', 'dementor',
  ],
};

/** Thai-script terms are matched after removing whitespace and zero-width characters. */
const THAI_TERMS = {
  'ip-ninja-anime': [
    'นารูโตะ', 'นารูโต', 'อุซึมากิ', 'ซาสึเกะ', 'ซาสุเกะ', 'อุจิวะ', 'คาคาชิ', 'อิทาจิ',
    'มาดาระ', 'โฮคาเงะ', 'โคโนฮะ', 'เนตรวงแหวน', 'ราเซนกัน', 'จิโดริ',
    'คาถาแยกเงา', 'แยกร่างเงา', 'นินจาคาถา', 'ชาริงกัน', 'คุรามะ', 'จิไรยะ', 'โอโรจิมารุ',
  ],
  'ip-wizard-novel': [
    'แฮร์รี่พอตเตอร์', 'พอตเตอร์', 'ฮอกวอตส์', 'ฮอกวอร์ตส์', 'โวลเดอมอร์', 'ดัมเบิลดอร์',
    'เฮอร์ไมโอนี่', 'วีสลีย์', 'กริฟฟินดอร์', 'สลิธีริน', 'มักเกิ้ล', 'มักเกิล', 'ควิดดิช',
    'ฮอร์ครักซ์', 'เดเมนเตอร์', 'อัซคาบัน',
  ],
  // Ethnic references that must never appear (Clause 2(d) — no ethnic defamation).
  // ('ขอม' is matched only in compounds: as a bare substring it collides with ขอ+ม… words.)
  'cultural-ethnic': [
    'เขมร', 'อักษรขอม', 'ชาวขอม', 'คาถาขอม', 'ยันต์ขอม', 'มนต์ขอม', 'ขอมดำ', 'ขอมโบราณ',
    'แขกดำ', 'ไอ้แขก', 'ไอ้ญวน', 'ไอ้ลาว', 'ไอ้พม่า',
  ],
  // Real Buddhist virtues / chants must never be used as game "spells".
  'religious-chant': [
    'พุทธคุณ', 'ธรรมคุณ', 'สังฆคุณ', 'นะโมตัสสะ', 'ตัสสะภะคะวะโต', 'อิติปิโส', 'อะระหัง',
    'สัมมาสัมพุทธัสสะ', 'พุทธังสะระณัง', 'ธัมมังสะระณัง', 'สังฆังสะระณัง', 'ชินบัญชร',
    'นะมะพะธะ', 'นะโมพุทธายะ', 'พาหุงมหากา', 'กรณียเมตตสูตร', 'พุทธมนต์', 'บทสวดมนต์',
    'พระคาถา', 'พุทโธ', 'พระพุทธเจ้า', 'พระธรรม', 'พระสงฆ์', 'ปริตร', 'คาถาเงินล้าน',
  ],
};

const LATIN_RELIGIOUS = ['namotassa', 'itipiso', 'buddhanussati', 'jinabanchara', 'buddhakhun', 'khmer'];

function normalizeBase(text) {
  return String(text ?? '').normalize('NFKC').replace(ZERO_WIDTH, '').toLowerCase();
}

function compactLatin(text) {
  let out = '';
  for (const ch of normalizeBase(text)) {
    const mapped = LEET[ch] ?? ch;
    if (mapped >= 'a' && mapped <= 'z') out += mapped;
  }
  return out;
}

function compactThai(text) {
  return normalizeBase(text).replace(/[\s\p{P}\p{S}]/gu, '');
}

/**
 * Inspect any text. Returns { safe, hits: [{ term, category }] }.
 * Never throws; non-string input is coerced.
 */
export function checkText(text) {
  const hits = [];
  const latin = compactLatin(text);
  const thai = compactThai(text);
  for (const [category, terms] of Object.entries(LATIN_TERMS)) {
    for (const term of terms) if (latin.includes(term)) hits.push({ term, category });
  }
  for (const term of LATIN_RELIGIOUS) {
    if (latin.includes(term)) hits.push({ term, category: term === 'khmer' ? 'cultural-ethnic' : 'religious-chant' });
  }
  for (const [category, terms] of Object.entries(THAI_TERMS)) {
    for (const term of terms) if (thai.includes(term)) hits.push({ term, category });
  }
  return { safe: hits.length === 0, hits };
}

export function isSafe(text) {
  return checkText(text).safe;
}

/** Deep-scan every string inside a JSON-like value. */
export function checkValue(value, depth = 0) {
  if (depth > 6 || value == null) return { safe: true, hits: [] };
  if (typeof value === 'string') return checkText(value);
  if (typeof value !== 'object') return { safe: true, hits: [] };
  const hits = [];
  const items = Array.isArray(value) ? value : Object.entries(value).flat();
  for (const item of items) hits.push(...checkValue(item, depth + 1).hits);
  return { safe: hits.length === 0, hits };
}

/**
 * Filter AI output: if unsafe (or empty), the deterministic fallback is returned instead.
 * The fallback itself is checked too; if it somehow fails, a neutral string is used.
 */
export function filterAiText(text, fallback, { maxLength = 400 } = {}) {
  const raw = typeof text === 'string' ? text.trim().slice(0, maxLength) : '';
  const verdict = checkText(raw);
  if (raw && verdict.safe) return { text: raw, blocked: false, hits: [] };
  const safeFallback = isSafe(fallback) ? fallback : 'อาคมสงบนิ่ง';
  return { text: safeFallback, blocked: Boolean(raw), hits: verdict.hits };
}

export const SAFETY_CATEGORIES = Object.freeze([
  'ip-ninja-anime', 'ip-wizard-novel', 'cultural-ethnic', 'religious-chant',
]);
