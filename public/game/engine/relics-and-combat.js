// SAIYAVET (ไสยเวทย์) — relic, spell, spirit and boss-combat rules.
// Pure logic: no DOM, no audio, no camera. All time values are milliseconds
// supplied by the caller (`now`), so the same engine runs in the browser, in
// tests and in a headless simulation.

/* ───────────────────────────── constants ───────────────────────────── */

export const EMPOWER_WINDOW_MS = 1800;
export const EMPOWER_GRACE_MS = 150;
export const STARTING_TABA = 160;
export const SPIRIT_COST_MP = 25;
export const SPIRIT_DURATION_MS = 20000;
export const SPIRIT_CAST_MS = 1120;
export const MAX_SHADOW = 100;
export const MP_REGEN_PER_SEC = 5;
export const SHADOW_DECAY_PER_SEC = 0.6;
export const CRIT_MULT = 1.75;
export const TELEGRAPH_MS = 1800;
export const OWN_PATH_BONUS = 1.15;
export const MEDITATE_MP_RESTORE = 30;
export const HISTORY_LIMIT = 200;

export const MUDRA_IDS = Object.freeze(['lotus', 'fang', 'wing']);

/* ─────────────────────────────── paths ─────────────────────────────── */

export const PATHS = Object.freeze({
  white: Object.freeze({
    id: 'white',
    nameTh: 'สายขาว · เพ่งกสิณสมาธิ',
    nameEn: 'White Path · Kasina Focus',
    color: '#f2e6c2',
    description: 'ตั้งสมาธิเพ่งจิตให้นิ่ง ฟื้นพลังและล้างเงามืด เกราะแน่นหนา ผู้ที่นิ่งพอจะสะสมพลังได้เองเมื่อประกบมือค้างไว้',
  }),
  dark: Object.freeze({
    id: 'dark',
    nameTh: 'สายดำ · อาคมต้องห้าม',
    nameEn: 'Dark Path · Forbidden Charms',
    color: '#a23b72',
    description: 'ปลุกของขลังและมนต์เงาสะกด ทำลายล้างรุนแรงแต่เงามืดจะสะสมในตัว ต้องคุมให้อยู่',
  }),
  hybrid: Object.freeze({
    id: 'hybrid',
    nameTh: 'สายผสม · อาคมสองภพ',
    nameEn: 'Hybrid Path · Two-Realm Craft',
    color: '#d6a84f',
    description: 'ผสานแสงกับเงา เรียกพลังสองภพและอัญเชิญผู้พิทักษ์ เป็นสายที่เปิดทางให้ตัวอัญเชิญขั้นสูง',
  }),
});

/* ─────────────────────────────── relics ─────────────────────────────── */

const ZERO_STATS = Object.freeze({
  dmgPct: 0, atkPct: 0, defPct: 0, critPct: 0, mpBonus: 0,
  shadowReductionPct: 0, voiceThresholdDelta: 0, mudraThresholdDelta: 0, summonBonusPct: 0,
});

const relic = (data) => Object.freeze({ ...data, stats: Object.freeze({ ...ZERO_STATS, ...data.stats }) });

export const RELICS = Object.freeze([
  relic({
    id: 'meed-mor', nameTh: 'มีดหมออาคม', nameEn: 'Sorcerer’s Blade', tokenType: 0, costTaba: 120,
    image: './assets/art/relic-meed-mor.png',
    stats: { dmgPct: 25, atkPct: 0, defPct: 0, critPct: 15, mpBonus: 0, shadowReductionPct: 0, voiceThresholdDelta: 0, mudraThresholdDelta: 0, summonBonusPct: 0 },
    loreTh: 'มีดสั้นด้ามไม้ตะเคียนที่หมอผีเฒ่าใช้ตัดเส้นเงา ใครกุมไว้ ใบมีดจะรู้เองว่าจุดอ่อนของศัตรูอยู่ตรงไหน',
  }),
  relic({
    id: 'takrud', nameTh: 'ตะกรุดมหาอุด', nameEn: 'Maha-Ut Scroll Charm', tokenType: 1, costTaba: 100,
    image: './assets/art/relic-takrud.png',
    stats: { dmgPct: 0, atkPct: 0, defPct: 30, critPct: 0, mpBonus: 25, shadowReductionPct: 30, voiceThresholdDelta: 0, mudraThresholdDelta: 0, summonBonusPct: 0 },
    loreTh: 'แผ่นตะกั่วจารยันต์ม้วนแน่นเป็นแท่ง ร้อยเชือกด้ายดิบ ปิดทวารเงาไม่ให้คมอาคมของศัตรูทะลุเข้ามาได้',
  }),
  relic({
    id: 'luk-sakod', nameTh: 'ลูกสะกดจิตนิ่ง', nameEn: 'Stillness Bead', tokenType: 2, costTaba: 150,
    image: './assets/art/relic-luk-sakod.png',
    stats: { dmgPct: 0, atkPct: 0, defPct: 0, critPct: 0, mpBonus: 0, shadowReductionPct: 0, voiceThresholdDelta: -0.10, mudraThresholdDelta: -0.08, summonBonusPct: 0 },
    loreTh: 'ลูกแก้วดำสนิทที่ทำให้จิตนิ่งจนบทสวดและท่ามือที่เพี้ยนไปเล็กน้อยยังถูกรับรู้ ผู้พกไว้จะร่ายได้อย่างผ่อนคลายขึ้น',
  }),
  relic({
    id: 'khiao-suea', nameTh: 'เขี้ยวเสือสมิง', nameEn: 'Saming Tiger Fang', tokenType: 3, costTaba: 180,
    image: './assets/art/relic-khiao-suea.png',
    stats: { dmgPct: 0, atkPct: 20, critPct: 20, defPct: 0, mpBonus: 0, shadowReductionPct: 0, voiceThresholdDelta: 0, mudraThresholdDelta: 0, summonBonusPct: 30 },
    loreTh: 'เขี้ยวของเสือที่ผ่านร้อยปีจนกลายเป็นสมิง เรียกวิญญาณผู้พิทักษ์ให้ออกมาแรงและเร็วกว่าเดิม',
  }),
]);

export const RELIC_MAP = Object.freeze(Object.fromEntries(RELICS.map((r) => [r.id, r])));
export const getRelic = (id) => RELIC_MAP[id] || null;

/* ────────────────────── channel spirits (วิญญาณเชิญลง) ────────────────────── */

const spirit = (data) => Object.freeze({ ...data, sealSeq: Object.freeze([...data.sealSeq]), aliases: Object.freeze([...data.aliases]), bonus: Object.freeze({ ...data.bonus }) });

export const CHANNEL_SPIRITS = Object.freeze([
  spirit({
    id: 'naga', nameTh: 'พญานาค', nameEn: 'Naga King', color: '#3fb8a6',
    damage: 42, impactMs: 670,
    buffSummaryTh: 'ป้องกัน +15% · ลดเงามืดที่รับ 20%',
    chantTh: 'พญานาค', chantEn: 'Naga',
    sealSeq: ['lotus', 'fang', 'fang'],
    aliases: ['พญานาค', 'พระยานาค', 'นาค', 'พะยานาค', 'พญานาก', 'นาก', 'phaya naga', 'naga', 'nagar'],
    bonus: { defPct: 15, shadowReductionPct: 20 },
  }),
  spirit({
    id: 'garuda', nameTh: 'พญาครุฑ', nameEn: 'Garuda King', color: '#e3a935',
    damage: 56, impactMs: 650,
    buffSummaryTh: 'พลังโจมตี +20% · คริติคอล +5%',
    chantTh: 'พญาครุฑ', chantEn: 'Garuda',
    sealSeq: ['wing', 'lotus', 'wing'],
    aliases: ['พญาครุฑ', 'พระยาครุฑ', 'ครุฑ', 'พะยาครุฑ', 'พญาครุต', 'ครุต', 'ครุด', 'phaya garuda', 'garuda', 'karuda'],
    bonus: { atkPct: 20, critPct: 5 },
  }),
  spirit({
    id: 'suea-saming', nameTh: 'เสือสมิง', nameEn: 'Saming Tiger', color: '#d9732a',
    damage: 48, impactMs: 570,
    buffSummaryTh: 'ความเสียหาย +10% · คริติคอล +15%',
    chantTh: 'เสือสมิง', chantEn: 'Saming',
    sealSeq: ['fang', 'wing', 'wing'],
    aliases: ['เสือสมิง', 'สมิง', 'เสือ', 'เสือสะหมิง', 'เสือสมิ', 'สะหมิง', 'suea saming', 'saming', 'tiger'],
    bonus: { dmgPct: 10, critPct: 15 },
  }),
  spirit({
    id: 'ling-lom', nameTh: 'ลิงลม', nameEn: 'Wind Monkey', color: '#8fb85a',
    damage: 44, impactMs: 705,
    buffSummaryTh: 'ร่ายง่ายขึ้น (เสียง −0.05 · ท่ามือ −0.04) · MP สูงสุด +10',
    chantTh: 'ลิงลม', chantEn: 'Ling Lom',
    sealSeq: ['wing', 'lotus', 'lotus'],
    aliases: ['ลิงลม', 'ลิง', 'ลิงรม', 'ลิงลง', 'หลิงลม', 'ling lom', 'monkey', 'lom'],
    bonus: { mpBonus: 10, voiceThresholdDelta: -0.05, mudraThresholdDelta: -0.04 },
  }),
  spirit({
    id: 'erawan', nameTh: 'ช้างเอราวัณ', nameEn: 'Erawan Elephant', color: '#9aa7ff',
    damage: 56, impactMs: 630,
    buffSummaryTh: 'พลังชีวิตสูงสุด +40 · พลังอัญเชิญ +25%',
    chantTh: 'ช้างเอราวัณ', chantEn: 'Erawan',
    sealSeq: ['lotus', 'fang', 'lotus'],
    aliases: ['ช้างเอราวัณ', 'เอราวัณ', 'เอราวัน', 'ช้างเอราวัน', 'ช้าง', 'erawan', 'elephant', 'airavata'],
    bonus: { hpBonus: 40, summonBonusPct: 25 },
  }),
]);

export const SPIRIT_MAP = Object.freeze(Object.fromEntries(CHANNEL_SPIRITS.map((s) => [s.id, s])));
export const getSpirit = (id) => SPIRIT_MAP[id] || null;
export const spiritStrikeDamage = (spirit, stats) => Math.round(spirit.damage * stats.summonMult * stats.dmgMult);

/* ─────────────────────────────── spells ─────────────────────────────── */

const spell = (data) => Object.freeze({
  shieldMs: 0, shadowDelta: 0, cooldownMs: 0, mpRestore: 0, ultimate: false, ...data,
  aliases: Object.freeze([...data.aliases]), sealSeq: Object.freeze([...data.sealSeq]),
});

export const SPELLS = Object.freeze([
  // ── สายขาว ──
  spell({
    id: 'phaeng-kasin', path: 'white', nameTh: 'เพ่งกสิณ', nameEn: 'Kasina Focus', kind: 'meditate',
    chantTh: 'เพ่งกสิณ', sealSeq: ['lotus', 'lotus'], mpCost: 0, baseDamage: 0,
    shieldMs: 2600, shadowDelta: -22, mpRestore: MEDITATE_MP_RESTORE, cooldownMs: 3500,
    aliases: ['เพ่งกสิณ', 'เพ่งกะสิน', 'เพงกสิน', 'กสิณ', 'เพ่งกระสิน', 'เพ่งกระสินธุ์', 'เพ่งสิน', 'เพงกะสิน', 'กะสิน', 'กระสิน', 'สมาธิ', 'kasina', 'phaeng kasin', 'focus'],
    descriptionTh: 'ตั้งจิตนิ่งเพ่งวงกสิณ ฟื้น MP ล้างเงามืด และตั้งรับแรงโจมตีได้ครึ่งหนึ่ง',
  }),
  spell({
    id: 'kro-maha-ut', path: 'white', nameTh: 'เกราะมหาอุด', nameEn: 'Maha-Ut Ward', kind: 'shield',
    chantTh: 'เกราะมหาอุด', sealSeq: ['lotus', 'wing'], mpCost: 20, baseDamage: 10,
    shieldMs: 4500, shadowDelta: -8,
    aliases: ['เกราะมหาอุด', 'มหาอุด', 'มหาอุตม์', 'เกราะ', 'เกาะมหาอุด', 'เกราะมหาอุต', 'เกาะมหาอุต', 'เกราะมหาอุดม', 'มหาอุต', 'kro maha ut', 'maha ut', 'shield', 'ward'],
    descriptionTh: 'ชักเกราะยันต์ครอบกาย รับแรงโจมตีได้เกือบสามส่วน ถ้าร่ายตอนศัตรูเตรียมตวัดจะปัดป้องและสะท้อนกลับ',
  }),
  // ── สายดำ ──
  spell({
    id: 'plook-khong', path: 'dark', nameTh: 'ปลุกของอาคม', nameEn: 'Awaken the Charm', kind: 'attack',
    chantTh: 'ปลุกของอาคม', sealSeq: ['fang', 'fang'], mpCost: 15, baseDamage: 30, shadowDelta: 12,
    aliases: ['ปลุกของอาคม', 'ปลุกของ', 'ปลุกเสก', 'ปลูกของอาคม', 'ปลูกของ', 'ปลุกคลอง', 'ปลุกอาคม', 'ของอาคม', 'plook khong', 'ploek khong', 'awaken'],
    descriptionTh: 'ปลุกของขลังให้ออกฤทธิ์ พุ่งเข้าใส่ศัตรูทันที แลกกับเงามืดที่เพิ่มขึ้น',
  }),
  spell({
    id: 'mon-ngao-sakot', path: 'dark', nameTh: 'มนต์เงาสะกด', nameEn: 'Shadow Binding Verse', kind: 'attack',
    chantTh: 'มนต์เงาสะกด', sealSeq: ['fang', 'lotus'], mpCost: 28, baseDamage: 52, shadowDelta: 20,
    aliases: ['มนต์เงาสะกด', 'มนต์เงา', 'เงาสะกด', 'มนเงาสะกด', 'มนเงา', 'มนต์เงาสะกต', 'มนต์เงาสก๊อต', 'สะกดเงา', 'mon ngao sakot', 'shadow', 'sakot', 'bind'],
    descriptionTh: 'บทสวดดึงเงาของศัตรูมารัดตัว ความเสียหายสูงแต่เงามืดพุ่งเร็ว',
  }),
  // ── สายผสม ──
  spell({
    id: 'khluen-song-phop', path: 'hybrid', nameTh: 'คลื่นสองภพ', nameEn: 'Twin Realm Wave', kind: 'attack',
    chantTh: 'คลื่นสองภพ', sealSeq: ['wing', 'wing'], mpCost: 22, baseDamage: 40, shadowDelta: 6,
    aliases: ['คลื่นสองภพ', 'สองภพ', 'คลื่นสองโลก', 'คลื่นสองพบ', 'คืนสองภพ', 'คืนสองพบ', 'ขึ้นสองภพ', 'ขึ้นสองพบ', 'สองพบ', 'คลื่น', 'khluen song phop', 'song phop', 'wave', 'twin wave', 'dual'],
    descriptionTh: 'คลื่นแสงเงาจากสองภพซัดเข้าใส่ศัตรู สมดุลระหว่างพลังและราคาที่ต้องจ่าย',
  }),
  spell({
    id: 'an-choen-phithak', path: 'hybrid', nameTh: 'อัญเชิญพิทักษ์', nameEn: 'Summon the Guardian', kind: 'shield',
    chantTh: 'อัญเชิญพิทักษ์', sealSeq: ['wing', 'fang'], mpCost: 30, baseDamage: 14,
    shieldMs: 6000, shadowDelta: -4,
    aliases: ['อัญเชิญพิทักษ์', 'พิทักษ์', 'อัญเชิญ', 'อันเชิญพิทักษ์', 'อันเชิญพิทัก', 'อัญเชิญพิทัก', 'อันเชิญ', 'พิทัก', 'an choen phithak', 'phithak', 'guardian', 'protect'],
    descriptionTh: 'อัญเชิญผู้พิทักษ์มายืนคุ้มกัน เกราะยาวนานและสะท้อนความเสียหายกลับไปเมื่อปัดป้องได้ทัน',
  }),
  // ── ตัวอัญเชิญขั้นสูง ──
  spell({
    id: 'tua-mom', path: 'hybrid', nameTh: 'ตัวมอม', nameEn: 'Tua Mom', kind: 'summon', ultimate: true,
    chantTh: 'ตัวมอม', sealSeq: ['lotus', 'fang', 'wing'], mpCost: 60, baseDamage: 120, shadowDelta: 10,
    cooldownMs: 25000, summonAsset: './assets/art/summon-tua-mom.png',
    aliases: ['ตัวมอม', 'มอม', 'ตัวหมอม', 'ตัวมอง', 'ตัวม็อม', 'หมอม', 'tua mom', 'mom'],
    descriptionTh: 'อัญเชิญสัตว์หิมพานต์ตัวมอมมาขย้ำศัตรู ขัดจังหวะการตวัดของบอสหากร่ายทันขณะเตรียมตัว',
  }),
  spell({
    id: 'kwai-thanu', path: 'hybrid', nameTh: 'ควายธนู', nameEn: 'Kwai Thanu', kind: 'summon', ultimate: true,
    chantTh: 'ควายธนู', sealSeq: ['fang', 'wing', 'fang'], mpCost: 80, baseDamage: 170, shadowDelta: 14,
    cooldownMs: 30000, summonAsset: './assets/art/summon-kwai-thanu.png',
    aliases: ['ควายธนู', 'ธนู', 'ควายทะนู', 'ควายถนน', 'ควายธะนู', 'ทะนู', 'ควาย', 'kwai thanu', 'kwai', 'bow', 'buffalo'],
    descriptionTh: 'อัญเชิญควายธนูยิงห่าลูกศรเงา ความเสียหายสูงสุดของเกม ขัดจังหวะการตวัดของบอสได้',
  }),
]);

export const SPELL_MAP = Object.freeze(Object.fromEntries(SPELLS.map((s) => [s.id, s])));
export const getSpell = (id) => SPELL_MAP[id] || null;

/* ───────────────────────────── player stats ───────────────────────────── */

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const round3 = (x) => Math.round(x * 1000) / 1000;
const round2 = (x) => Math.round(x * 100) / 100;

export const BASE_STATS = Object.freeze({
  maxHp: 100, maxMp: 100, critChance: 0.05, voiceThreshold: 0.80, mudraThreshold: 0.35,
});
export const THRESHOLD_LIMITS = Object.freeze({
  voice: Object.freeze({ min: 0.25, max: 0.95 }),
  mudra: Object.freeze({ min: 0.20, max: 0.60 }),
});

export function normalizeRelicIds(ids) {
  const seen = new Set();
  const out = [];
  for (const id of Array.isArray(ids) ? ids : []) {
    if (RELIC_MAP[id] && !seen.has(id)) { seen.add(id); out.push(id); }
  }
  return out;
}

/**
 * Combine base stats + equipped relics + (optionally) a channelled spirit.
 * Returns plain numbers; nothing here is mutated state.
 */
export function computePlayerStats(equippedRelicIds = [], activeSpiritId = null) {
  const sum = { ...ZERO_STATS, hpBonus: 0 };
  const sources = normalizeRelicIds(equippedRelicIds).map((id) => RELIC_MAP[id].stats);
  if (activeSpiritId && SPIRIT_MAP[activeSpiritId]) sources.push(SPIRIT_MAP[activeSpiritId].bonus);
  for (const source of sources) for (const [key, value] of Object.entries(source)) sum[key] = (sum[key] || 0) + value;

  return {
    maxHp: BASE_STATS.maxHp + sum.hpBonus,
    maxMp: BASE_STATS.maxMp + sum.mpBonus,
    dmgMult: round3(1 + sum.dmgPct / 100),
    atkMult: round3(1 + sum.atkPct / 100),
    defReduction: round3(clamp(sum.defPct / 100, 0, 0.75)),
    critChance: round3(clamp(BASE_STATS.critChance + sum.critPct / 100, 0, 0.8)),
    shadowMult: round3(clamp(1 - sum.shadowReductionPct / 100, 0.2, 1)),
    summonMult: round3(1 + sum.summonBonusPct / 100),
    voiceThreshold: round2(clamp(BASE_STATS.voiceThreshold + sum.voiceThresholdDelta, THRESHOLD_LIMITS.voice.min, THRESHOLD_LIMITS.voice.max)),
    mudraThreshold: round2(clamp(BASE_STATS.mudraThreshold + sum.mudraThresholdDelta, THRESHOLD_LIMITS.mudra.min, THRESHOLD_LIMITS.mudra.max)),
  };
}

/* ───────────────────────────────── boss ───────────────────────────────── */

export const BOSS = Object.freeze({
  id: 'thao-ngao-laeng',
  nameTh: 'ท้าวเงาแล้ง',
  nameEn: 'Thao Ngao Laeng, Lord of the Parched Shadow',
  maxHp: 600,
  intervals: Object.freeze([7000, 6000, 5000]),
  strikeDamage: Object.freeze([14, 18, 22]),
  strongEvery: 3,
  strongMult: 1.8,
  strikeNames: Object.freeze({ normal: 'เงาแล้งกวาด', strong: 'เงาแล้งกลืนฟ้า' }),
  dialogue: Object.freeze({
    idle: 'เจ้าตัวน้อย… กล้าดีอย่างไรมาเหยียบแดนแห้งแล้งของข้า',
    start: 'เงาของข้ากลืนฝนมาร้อยปี เจ้าคิดว่าเทียนเล่มเดียวจะต้านได้หรือ',
    telegraph: 'เงาแล้งกำลังรวมตัว… ตั้งรับให้ทัน!',
    strong: 'เงาแล้งกลืนฟ้า! รับให้ได้ ไม่อย่างนั้นสิ้นแน่!',
    hit: 'ฮึ… เล็กน้อย',
    parry: 'เจ้า… ปัดอาคมของข้าได้อย่างไร!',
    phase2: 'ได้ ข้าจะไม่ปรานีอีกแล้ว เงาแล้งจะคลุมทั่วแดน',
    phase3: 'อย่าคิดว่าข้าหมดแรง! แล้งนี้จะไม่มีวันสิ้น!',
    victory: 'ฝน… ฝนกำลังมา… ข้าแพ้แล้วหรือ…',
    defeat: 'แดนนี้เป็นของเงาแล้งชั่วนิรันดร์',
  }),
});

/* ───────────────────────────────── battle ───────────────────────────────── */

const TABA_PER_CAST = Object.freeze({ attack: 6, shield: 8, meditate: 8, summon: 15 });
const TABA_EMPOWER_BONUS = 6;
const TABA_PARRY = 20;
const TABA_PHASE = 25;
const TABA_VICTORY = 220;
const TABA_SPIRIT = 5;
const GUARD_FACTOR = Object.freeze({ shield: 0.35, meditate: 0.5 });
const BACKLASH_DAMAGE = 12;
const BACKLASH_RESET = 60;

const phaseOf = (hp, maxHp) => (hp / maxHp > 2 / 3 ? 1 : hp / maxHp > 1 / 3 ? 2 : 3);
const sealBit = (id) => { const i = MUDRA_IDS.indexOf(id); return i < 0 ? 0 : 1 << i; };

export class SaiyavetBattle {
  constructor({ path = 'hybrid', equippedRelics = [], activeSpiritId = null, rng = Math.random } = {}) {
    this.path = PATHS[path] ? path : 'hybrid';
    this.rng = typeof rng === 'function' ? rng : Math.random;
    this.equippedRelics = normalizeRelicIds(equippedRelics);
    this.boundSpiritId = SPIRIT_MAP[activeSpiritId] ? activeSpiritId : null;
    this.taba = STARTING_TABA;
    this._init();
  }

  /* ── lifecycle ── */

  _init() {
    this.status = 'idle';
    this.activeSpirit = this.boundSpiritId;
    this.spiritUntil = this.boundSpiritId ? Infinity : 0;
    this.spiritReadyAt = 0;
    this.pendingSpiritStrike = null;
    this.lastSpiritHit = null;
    this.stats = computePlayerStats(this.equippedRelics, this.activeSpirit);
    this.hp = this.stats.maxHp;
    this.mp = this.stats.maxMp;
    this.shadow = 0;
    this.shieldUntil = 0;
    this.guardFactor = 1;
    this.cooldowns = {};
    this.bossHp = BOSS.maxHp;
    this.phase = 1;
    this.telegraph = null;
    this.attackNumber = 0;
    this.nextIsStrong = false;
    this.nextAttackAt = null;
    this.dialogue = BOSS.dialogue.idle;
    this.castCount = 0;
    this.sealMask = 0;
    this.chantIds = [];
    this.lastCast = null;
    this.history = [];
    this.clockStarted = false;
    this.now = null;
  }

  /** Begin (or restart) a fight. `now` is optional; the clock otherwise starts at the first timed call. */
  start(now) {
    this._init();
    this.status = 'active';
    if (Number.isFinite(now)) this._startClock(now);
    this.dialogue = BOSS.dialogue.start;
    this._log('start', { path: this.path });
    return this.getState();
  }

  _startClock(now) {
    this.clockStarted = true;
    this.now = now;
    this.nextAttackAt = now + this._interval();
    this.nextIsStrong = (this.attackNumber + 1) % BOSS.strongEvery === 0;
  }

  _interval() { return BOSS.intervals[this.phase - 1]; }

  _log(type, data = {}) {
    const entry = { type, at: this.now ?? 0, ...data };
    this.history.push(entry);
    if (this.history.length > HISTORY_LIMIT) this.history.splice(0, this.history.length - HISTORY_LIMIT);
    return entry;
  }

  /* ── equipment / spirit ── */

  setEquippedRelics(ids) {
    this.equippedRelics = normalizeRelicIds(ids);
    this._restat();
    return this.stats;
  }

  _restat() {
    const old = this.stats;
    this.stats = computePlayerStats(this.equippedRelics, this.activeSpirit);
    const hpDelta = this.stats.maxHp - old.maxHp;
    const mpDelta = this.stats.maxMp - old.maxMp;
    if (hpDelta > 0 && this.status !== 'idle') this.hp += hpDelta;
    if (mpDelta > 0 && this.status !== 'idle') this.mp += mpDelta;
    this.hp = Math.min(this.hp, this.stats.maxHp);
    this.mp = Math.min(this.mp, this.stats.maxMp);
    if (this.status === 'idle') { this.hp = this.stats.maxHp; this.mp = this.stats.maxMp; }
  }

  activateSpirit(spiritId, now) {
    return this._activateSpirit(spiritId, now);
  }

  castSpirit(spiritId, { now, source = 'manual' } = {}) {
    return this._activateSpirit(spiritId, now, source);
  }

  _activateSpirit(spiritId, now, attackSource) {
    const found = SPIRIT_MAP[spiritId];
    if (!found) return { ok: false, reason: 'unknown' };
    if (this.status !== 'active') return { ok: false, reason: 'inactive' };
    this._advance(now);
    if (this.status !== 'active') return { ok: false, reason: 'inactive' };
    const at = this.now;
    const refreshed = this.activeSpirit === spiritId;
    if (refreshed && attackSource === undefined) {
      // Re-chanting the same spirit refreshes it for free.
      this.spiritUntil = at + SPIRIT_DURATION_MS;
      this._log('spirit-refresh', { spiritId });
      return { ok: true, spiritId, refreshed: true, mpSpent: 0, until: this.spiritUntil };
    }
    if (attackSource !== undefined && at < this.spiritReadyAt) {
      return { ok: false, reason: 'cooldown', remainingMs: this.spiritReadyAt - at };
    }
    if (this.mp < SPIRIT_COST_MP) return { ok: false, reason: 'mp', cost: SPIRIT_COST_MP };
    this.mp -= SPIRIT_COST_MP;
    this.activeSpirit = spiritId;
    this.spiritUntil = at + SPIRIT_DURATION_MS;
    this._restat();
    if (!refreshed) this.taba += TABA_SPIRIT;
    this._log(refreshed ? 'spirit-refresh' : 'spirit', { spiritId });
    if (attackSource !== undefined) {
      this.spiritReadyAt = at + SPIRIT_CAST_MS;
      this.pendingSpiritStrike = { spiritId, at: at + found.impactMs, damage: spiritStrikeDamage(found, this.stats), source: attackSource };
    }
    return { ok: true, spiritId, refreshed, mpSpent: SPIRIT_COST_MP, until: this.spiritUntil };
  }

  /* ── time ── */

  tick(now) {
    if (this.status !== 'active') return [];
    const before = this.history.length;
    this._advance(now);
    return this.history.slice(before);
  }

  /** Advance the simulated clock to `now`, resolving everything that was scheduled up to then. */
  _advance(now) {
    if (this.status !== 'active') return;
    if (!this.clockStarted) this._startClock(Number.isFinite(now) ? now : 0);
    const target = Number.isFinite(now) ? Math.max(now, this.now) : this.now;
    const strike = this.pendingSpiritStrike;
    if (strike && strike.at <= target) {
      this.pendingSpiritStrike = null;
      this._advanceTo(strike.at);
      if (this.status !== 'active') return;
      this._resolveSpiritStrike(strike);
    }
    if (this.status === 'active') this._advanceTo(target);
  }

  _resolveSpiritStrike(strike) {
    const spirit = SPIRIT_MAP[strike.spiritId];
    const damage = Math.min(this.bossHp, strike.damage);
    this.bossHp -= damage;
    this.castCount++;
    this.sealMask |= spirit.sealSeq.reduce((mask, seal) => mask | sealBit(seal), 0);
    if (!this.chantIds.includes(spirit.id)) this.chantIds.push(spirit.id);
    this.lastSpiritHit = this._log('spirit-hit', { spiritId: spirit.id, damage, source: strike.source });
    this._afterHit(damage);
  }

  _advanceTo(target) {
    // Boss schedule is resolved at its own timestamps (strikes may be older than `target`).
    while (this.status === 'active' && target >= this.nextAttackAt) {
      this.now = Math.max(this.now, this.nextAttackAt - TELEGRAPH_MS);
      this._ensureTelegraph(this.nextAttackAt - TELEGRAPH_MS);
      this.now = this.nextAttackAt;
      this._strike(this.nextAttackAt);
    }
    if (this.status !== 'active') return;

    const dt = target - this.now;
    this.now = target;
    this.mp = Math.min(this.stats.maxMp, this.mp + (dt / 1000) * MP_REGEN_PER_SEC);
    this.shadow = Math.max(0, this.shadow - (dt / 1000) * SHADOW_DECAY_PER_SEC);
    if (this.activeSpirit && this.now >= this.spiritUntil) {
      const ended = this.activeSpirit;
      this.activeSpirit = null;
      this.spiritUntil = 0;
      this._restat();
      this._log('spirit-end', { spiritId: ended });
    }
    if (!this.telegraph && this.now >= this.nextAttackAt - TELEGRAPH_MS) this._ensureTelegraph(this.now);
  }

  _ensureTelegraph(startedAt) {
    if (this.telegraph) return;
    const strong = this.nextIsStrong;
    this.telegraph = {
      kind: strong ? 'strong' : 'normal',
      nameTh: strong ? BOSS.strikeNames.strong : BOSS.strikeNames.normal,
      startedAt,
      strikeAt: this.nextAttackAt,
    };
    this.dialogue = strong ? BOSS.dialogue.strong : BOSS.dialogue.telegraph;
    this._log('boss-telegraph', { kind: this.telegraph.kind, strikeAt: this.nextAttackAt });
  }

  _strike(at) {
    const strong = this.telegraph?.kind === 'strong' || this.nextIsStrong;
    let damage = BOSS.strikeDamage[this.phase - 1] * (strong ? BOSS.strongMult : 1);
    const guarded = at <= this.shieldUntil;
    damage *= 1 - this.stats.defReduction;
    if (guarded) damage *= this.guardFactor;
    damage = Math.round(damage);
    this.hp = Math.max(0, this.hp - damage);
    this.shadow = Math.min(MAX_SHADOW, this.shadow + (strong ? 14 : 8) * this.stats.shadowMult);
    this.attackNumber++;
    this.telegraph = null;
    this.nextIsStrong = (this.attackNumber + 1) % BOSS.strongEvery === 0;
    this.nextAttackAt = at + this._interval();
    this._log('boss-strike', { damage, strong, guarded });
    if (this.hp <= 0) {
      this.status = 'defeat';
      this.dialogue = BOSS.dialogue.defeat;
      this._log('defeat');
    }
  }

  _interrupt(now, by) {
    const strong = this.telegraph?.kind === 'strong';
    this.telegraph = null;
    this.nextAttackAt = now + this._interval();
    this.taba += TABA_PARRY;
    this.dialogue = BOSS.dialogue.parry;
    this._log('boss-interrupted', { by, strong });
  }

  /* ── casting ── */

  castSpell(spellId, { empowered = false, source = 'manual', spiritId = null, now } = {}) {
    if (this.status !== 'active') return { ok: false, reason: 'inactive' };
    const spell = SPELL_MAP[spellId];
    if (!spell) return { ok: false, reason: 'unknown' };
    this._advance(now);
    if (this.status !== 'active') return { ok: false, reason: 'inactive' };
    const at = this.now;

    // Second source of the same cast inside the window upgrades it — never a second MP charge.
    const last = this.lastCast;
    if (empowered && last && last.spellId === spellId && !last.empowered && at - last.at <= EMPOWER_WINDOW_MS + EMPOWER_GRACE_MS) {
      return this._upgrade(spell, last, at, source);
    }

    const readyAt = this.cooldowns[spellId] || 0;
    if (at < readyAt) return { ok: false, reason: 'cooldown', remainingMs: readyAt - at };
    if (spiritId && SPIRIT_MAP[spiritId] && this.activeSpirit !== spiritId) this.activateSpirit(spiritId, at);
    if (this.mp < spell.mpCost) return { ok: false, reason: 'mp', cost: spell.mpCost };

    this.mp -= spell.mpCost;
    if (spell.cooldownMs) this.cooldowns[spellId] = at + spell.cooldownMs;
    const mult = empowered ? 2 : 1;

    // Damage (attack, summon and the counter-strike of shield spells).
    let damage = 0;
    let crit = false;
    if (spell.baseDamage > 0) {
      damage = spell.baseDamage * this.stats.dmgMult;
      if (spell.kind === 'attack') damage *= this.stats.atkMult;
      if (spell.kind === 'summon') damage *= this.stats.summonMult;
      if (spell.path === this.path) damage *= OWN_PATH_BONUS;
      if (spell.path === 'dark') damage *= 1 + this.shadow / 200;
      if (this.rng() < this.stats.critChance) { crit = true; damage *= CRIT_MULT; }
      damage = Math.round(damage) * mult;
    }

    // Shadow: dark casting accumulates it, white casting purges it.
    const shadowChange = spell.shadowDelta > 0 ? spell.shadowDelta * this.stats.shadowMult : spell.shadowDelta * mult;
    this.shadow = clamp(this.shadow + shadowChange, 0, MAX_SHADOW);
    let backlash = false;
    if (this.shadow >= MAX_SHADOW) {
      backlash = true;
      this.hp = Math.max(0, this.hp - BACKLASH_DAMAGE);
      this.shadow = BACKLASH_RESET;
      this._log('shadow-backlash', { damage: BACKLASH_DAMAGE });
    }

    if (spell.mpRestore) this.mp = Math.min(this.stats.maxMp, this.mp + spell.mpRestore * mult);

    if (spell.shieldMs) {
      this.shieldUntil = Math.max(this.shieldUntil, at + spell.shieldMs * mult);
      this.guardFactor = GUARD_FACTOR[spell.kind] ?? 1;
    }

    // Only defensive casts and ultimate summons — never plain attacks — can break a telegraphed strike.
    let interrupted = false;
    if (this.telegraph && at < this.telegraph.strikeAt && (spell.kind === 'shield' || spell.kind === 'summon')) {
      this._interrupt(at, spellId);
      interrupted = true;
    }

    this.bossHp = Math.max(0, this.bossHp - damage);
    this.taba += TABA_PER_CAST[spell.kind] + (empowered ? TABA_EMPOWER_BONUS : 0);
    this.castCount++;
    this.sealMask |= spell.sealSeq.reduce((mask, seal) => mask | sealBit(seal), 0);
    if (!this.chantIds.includes(spell.id)) this.chantIds.push(spell.id);
    this.lastCast = { spellId, at, empowered, damage, shadowChange, kind: spell.kind };
    this._log('cast', { spellId, source, damage, crit, empowered, interrupted });

    this._afterHit(damage);
    if (this.hp <= 0 && this.status === 'active') {
      this.status = 'defeat';
      this.dialogue = BOSS.dialogue.defeat;
      this._log('defeat');
    }
    return {
      ok: true, spellId, kind: spell.kind, damage, crit, empowered, upgraded: false, interrupted,
      backlash, mpSpent: spell.mpCost, status: this.status,
    };
  }

  _upgrade(spell, last, at, source) {
    const extra = last.damage;
    if (spell.shieldMs) this.shieldUntil = Math.max(this.shieldUntil, last.at + spell.shieldMs * 2);
    if (spell.mpRestore) this.mp = Math.min(this.stats.maxMp, this.mp + spell.mpRestore);
    if (last.shadowChange < 0) this.shadow = clamp(this.shadow + last.shadowChange, 0, MAX_SHADOW);
    this.bossHp = Math.max(0, this.bossHp - extra);
    last.empowered = true;
    this.taba += TABA_EMPOWER_BONUS;
    this._log('cast-upgrade', { spellId: spell.id, source, damage: extra });
    this._afterHit(extra);
    return {
      ok: true, spellId: spell.id, kind: spell.kind, damage: extra, crit: false, empowered: true, upgraded: true,
      interrupted: false, backlash: false, mpSpent: 0, status: this.status,
    };
  }

  _afterHit(damage) {
    if (this.bossHp <= 0) {
      this.status = 'victory';
      this.telegraph = null;
      this.taba += TABA_VICTORY;
      this.dialogue = BOSS.dialogue.victory;
      this._log('victory', { taba: TABA_VICTORY });
      return;
    }
    const next = phaseOf(this.bossHp, BOSS.maxHp);
    if (next > this.phase) {
      this.phase = next;
      this.taba += TABA_PHASE;
      this.dialogue = next === 2 ? BOSS.dialogue.phase2 : BOSS.dialogue.phase3;
      this._log('boss-phase', { phase: next });
    } else if (damage > 0 && !this.telegraph && this.dialogue === BOSS.dialogue.idle) {
      this.dialogue = BOSS.dialogue.hit;
    }
  }

  /* ── snapshot ── */

  getState() {
    const r1 = (x) => Math.round(x * 10) / 10;
    return {
      status: this.status,
      path: this.path,
      now: this.now,
      player: {
        hp: Math.round(this.hp), maxHp: this.stats.maxHp,
        mp: r1(this.mp), maxMp: this.stats.maxMp,
        shadow: r1(this.shadow), maxShadow: MAX_SHADOW,
        taba: this.taba,
        activeSpirit: this.activeSpirit,
        spiritUntil: this.spiritUntil,
        shieldUntil: this.shieldUntil,
        stats: { ...this.stats },
        equippedRelics: [...this.equippedRelics],
      },
      boss: {
        id: BOSS.id, nameTh: BOSS.nameTh,
        hp: this.bossHp, maxHp: BOSS.maxHp,
        phase: this.phase,
        telegraph: this.telegraph ? { ...this.telegraph } : null,
        dialogue: this.dialogue,
        nextAttackAt: this.nextAttackAt,
      },
      spiritHit: this.lastSpiritHit ? { ...this.lastSpiritHit } : null,
      yantraSeedInputs: {
        path: this.path,
        castCount: this.castCount,
        sealMask: this.sealMask,
        chantIds: [...this.chantIds],
      },
      history: this.history.slice(-60).map((entry) => ({ ...entry })),
    };
  }
}
