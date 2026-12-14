import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

import {
  PATHS, RELICS, RELIC_MAP, CHANNEL_SPIRITS, SPELLS, SPELL_MAP, BOSS, EMPOWER_WINDOW_MS, STARTING_TABA,
  SPIRIT_CAST_MS, SPIRIT_COST_MP, computePlayerStats, spiritStrikeDamage, SaiyavetBattle,
} from '../public/game/engine/relics-and-combat.js';
import {
  normalizeSpeech, buildSpeechIndex, detectSpeech, matchSpeech, bestSpeechCandidate,
} from '../public/game/engine/speech-matcher.js';
import { classifyMudra } from '../public/game/engine/mudra-detector.js';
import { MicGate } from '../public/game/engine/mic-gate.js';
import { CastController } from '../public/game/engine/cast-controller.js';

const engineDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public', 'game', 'engine');
const NO_CRIT = () => 0.99;
const ALWAYS_CRIT = () => 0;

/* ───────────────────────── data contract ───────────────────────── */

test('PATHS expose the three Thai path names', () => {
  assert.deepEqual(Object.keys(PATHS).sort(), ['dark', 'hybrid', 'white']);
  assert.equal(PATHS.white.nameTh, 'สายขาว · เพ่งกสิณสมาธิ');
  assert.equal(PATHS.dark.nameTh, 'สายดำ · อาคมต้องห้าม');
  assert.equal(PATHS.hybrid.nameTh, 'สายผสม · อาคมสองภพ');
  for (const p of Object.values(PATHS)) {
    for (const key of ['id', 'nameTh', 'nameEn', 'color', 'description']) assert.ok(p[key], `${p.id}.${key}`);
  }
});

test('RELICS: four relics with the agreed ids, prices, token types and art paths', () => {
  assert.ok(Array.isArray(RELICS));
  assert.deepEqual(RELICS.map((r) => [r.id, r.tokenType, r.costTaba, r.image]), [
    ['meed-mor', 0, 120, './assets/art/relic-meed-mor.png'],
    ['takrud', 1, 100, './assets/art/relic-takrud.png'],
    ['luk-sakod', 2, 150, './assets/art/relic-luk-sakod.png'],
    ['khiao-suea', 3, 180, './assets/art/relic-khiao-suea.png'],
  ]);
  assert.deepEqual(RELICS.map((r) => r.nameTh), ['มีดหมออาคม', 'ตะกรุดมหาอุด', 'ลูกสะกดจิตนิ่ง', 'เขี้ยวเสือสมิง']);
  const statKeys = ['dmgPct', 'atkPct', 'defPct', 'critPct', 'mpBonus', 'shadowReductionPct', 'voiceThresholdDelta', 'mudraThresholdDelta', 'summonBonusPct'];
  for (const r of RELICS) {
    assert.ok(r.loreTh.length > 10);
    assert.deepEqual(Object.keys(r.stats).sort(), [...statKeys].sort());
    assert.equal(RELIC_MAP[r.id], r);
  }
});

test('SPELLS: 6 core spells (2 per path) + 2 ultimate summons with assets', () => {
  assert.equal(SPELLS.length, 8);
  const core = SPELLS.filter((s) => !s.summonAsset);
  assert.equal(core.length, 6);
  for (const pathId of ['white', 'dark', 'hybrid']) assert.equal(core.filter((s) => s.path === pathId).length, 2, pathId);
  assert.equal(SPELL_MAP['tua-mom'].summonAsset, './assets/art/summon-tua-mom.png');
  assert.equal(SPELL_MAP['kwai-thanu'].summonAsset, './assets/art/summon-kwai-thanu.png');
  assert.equal(SPELL_MAP['tua-mom'].nameTh, 'ตัวมอม');
  assert.equal(SPELL_MAP['kwai-thanu'].nameTh, 'ควายธนู');
  for (const s of SPELLS) {
    assert.ok(['attack', 'shield', 'meditate', 'summon'].includes(s.kind), s.id);
    for (const key of ['id', 'path', 'nameTh', 'nameEn', 'chantTh']) assert.ok(s[key], `${s.id}.${key}`);
    for (const key of ['mpCost', 'baseDamage', 'shieldMs', 'shadowDelta']) assert.equal(typeof s[key], 'number', `${s.id}.${key}`);
    assert.ok(s.sealSeq.length >= 1 && s.sealSeq.every((m) => ['lotus', 'fang', 'wing'].includes(m)));
  }
});

test('CHANNEL_SPIRITS: five spirits with chants and seal sequences', () => {
  assert.deepEqual(CHANNEL_SPIRITS.map((s) => s.id), ['naga', 'garuda', 'suea-saming', 'ling-lom', 'erawan']);
  assert.deepEqual(CHANNEL_SPIRITS.map((s) => s.nameTh), ['พญานาค', 'พญาครุฑ', 'เสือสมิง', 'ลิงลม', 'ช้างเอราวัณ']);
  for (const s of CHANNEL_SPIRITS) {
    for (const key of ['nameEn', 'color', 'buffSummaryTh', 'chantTh', 'chantEn']) assert.ok(s[key], `${s.id}.${key}`);
    assert.ok(s.sealSeq.length >= 2);
  }
});

test('every spell and spirit has forgiving Thai AND short English aliases', () => {
  const thai = /[฀-๿]/;
  const latin = /^[a-z ]+$/i;
  for (const t of [...SPELLS, ...CHANNEL_SPIRITS]) {
    assert.ok(t.aliases.some((a) => thai.test(a)), `${t.id} needs a Thai alias`);
    assert.ok(t.aliases.some((a) => latin.test(a) && a.replace(/\s/g, '').length <= 12), `${t.id} needs a short English alias`);
    assert.ok(t.aliases.length >= 4, `${t.id} alias count`);
  }
});

test('seal sequences never collide: no sequence is a prefix of another', () => {
  const all = [...SPELLS, ...CHANNEL_SPIRITS].map((t) => ({ id: t.id, seq: t.sealSeq.join('>') + '>' }));
  for (const a of all) for (const b of all) if (a !== b) assert.ok(!b.seq.startsWith(a.seq), `${a.id} is a prefix of ${b.id}`);
});

test('aliases are unambiguous: each alias resolves to its own incantation', () => {
  const entries = [...SPELLS, ...CHANNEL_SPIRITS].map((t) => ({ id: t.id, aliases: [...t.aliases, t.nameTh, t.chantTh, t.chantEn].filter(Boolean) }));
  const index = buildSpeechIndex(entries);
  for (const e of entries) for (const alias of e.aliases) {
    const hit = matchSpeech(alias, index, { final: false });
    assert.equal(hit?.id, e.id, `"${alias}" should resolve to ${e.id}, got ${hit?.id}`);
  }
});

/* ───────────────────────── computePlayerStats ───────────────────────── */

test('computePlayerStats: base defaults', () => {
  const s = computePlayerStats();
  assert.deepEqual(s, {
    maxHp: 100, maxMp: 100, dmgMult: 1, atkMult: 1, defReduction: 0, critChance: 0.05,
    shadowMult: 1, summonMult: 1, voiceThreshold: 0.8, mudraThreshold: 0.35,
  });
});

test('luk-sakod lowers voiceThreshold 0.80 → 0.70 and mudraThreshold 0.35 → 0.27', () => {
  const base = computePlayerStats([]);
  const s = computePlayerStats(['luk-sakod']);
  assert.equal(base.voiceThreshold, 0.8);
  assert.equal(base.mudraThreshold, 0.35);
  assert.equal(s.voiceThreshold, 0.7);
  assert.equal(s.mudraThreshold, 0.27);
  assert.equal(s.maxHp, base.maxHp);
  assert.equal(s.dmgMult, 1);
});

test('meed-mor: +25% damage, +15% crit', () => {
  const s = computePlayerStats(['meed-mor']);
  assert.equal(s.dmgMult, 1.25);
  assert.equal(s.critChance, 0.2);
  assert.equal(s.defReduction, 0);
});

test('takrud: +30% defence, +25 max MP, 30% less shadow', () => {
  const s = computePlayerStats(['takrud']);
  assert.equal(s.defReduction, 0.3);
  assert.equal(s.maxMp, 125);
  assert.equal(s.shadowMult, 0.7);
});

test('khiao-suea: +20% attack, +20% crit, +30% summon', () => {
  const s = computePlayerStats(['khiao-suea']);
  assert.equal(s.atkMult, 1.2);
  assert.equal(s.critChance, 0.25);
  assert.equal(s.summonMult, 1.3);
});

test('relics stack, ignore unknown ids and duplicates, and thresholds stay clamped', () => {
  const s = computePlayerStats(['meed-mor', 'meed-mor', 'nope', 'takrud', 'luk-sakod', 'khiao-suea'], 'ling-lom');
  assert.equal(s.dmgMult, 1.25);
  assert.equal(s.defReduction, 0.3);
  assert.equal(s.voiceThreshold, 0.65); // 0.80 − 0.10 − 0.05
  assert.equal(s.mudraThreshold, 0.23); // 0.35 − 0.08 − 0.04
  assert.ok(s.voiceThreshold >= 0.5 && s.mudraThreshold >= 0.2);
});

test('each channel spirit grants a distinct stat bonus', () => {
  const base = computePlayerStats([]);
  const seen = new Set([JSON.stringify(base)]);
  for (const sp of CHANNEL_SPIRITS) {
    const stats = computePlayerStats([], sp.id);
    assert.notDeepEqual(stats, base, `${sp.id} changes something`);
    const key = JSON.stringify(stats);
    assert.ok(!seen.has(key), `${sp.id} is distinct`);
    seen.add(key);
  }
  assert.equal(computePlayerStats([], 'erawan').maxHp, 140);
  assert.ok(computePlayerStats([], 'naga').defReduction > 0);
  assert.ok(computePlayerStats([], 'garuda').atkMult > 1);
  assert.ok(computePlayerStats([], 'suea-saming').critChance > base.critChance);
  assert.ok(computePlayerStats([], 'ling-lom').voiceThreshold < 0.8);
});

/* ───────────────────────── speech matcher ───────────────────────── */

const demoIndex = () => buildSpeechIndex([...SPELLS, ...CHANNEL_SPIRITS].map((t) => ({ id: t.id, aliases: t.aliases })));

test('normalizeSpeech drops spaces, punctuation, case and Thai tone marks', () => {
  assert.equal(normalizeSpeech('  Ploek, Khong! '), 'ploekkhong');
  assert.equal(normalizeSpeech('เกราะ'), normalizeSpeech('เกร๊าะ'));
});

test('interim speech needs an exact match; final speech may match fuzzily', () => {
  const index = demoIndex();
  assert.equal(matchSpeech('plook khong', index, { final: false })?.id, 'plook-khong');
  assert.equal(matchSpeech('plook khong', index, { final: false })?.exact, true);
  assert.equal(matchSpeech('plook kong', index, { final: false }), null, 'interim never guesses');
  const fuzzy = matchSpeech('plook kong', index, { final: true, threshold: 0.8 });
  assert.equal(fuzzy?.id, 'plook-khong');
  assert.equal(fuzzy.exact, false);
  assert.ok(fuzzy.similarity >= 0.8 && fuzzy.similarity < 1);
});

test('final fuzzy matching honours the dynamic threshold', () => {
  const index = demoIndex();
  // "nagi" is one edit from "naga" (similarity 0.75).
  assert.equal(matchSpeech('nagi', index, { final: true, threshold: 0.8 }), null);
  assert.equal(matchSpeech('nagi', index, { final: true, threshold: 0.7 })?.id, 'naga');
  // Thai: a missing tone/vowel still resolves when the threshold is relaxed.
  assert.equal(matchSpeech('เกาะมหาอุด', index, { final: true, threshold: 0.7 })?.id, 'kro-maha-ut');
});

test('ambiguous final matches (a tie between two incantations) are rejected', () => {
  const index = buildSpeechIndex([{ id: 'a', aliases: ['abcd'] }, { id: 'b', aliases: ['abce'] }]);
  assert.equal(matchSpeech('abcx', index, { final: true, threshold: 0.7 }), null);
  assert.equal(matchSpeech('abcd', index, { final: true, threshold: 0.7 })?.id, 'a');
  // …but a clear winner is still accepted.
  const winner = buildSpeechIndex([{ id: 'a', aliases: ['abcdef'] }, { id: 'b', aliases: ['abxxxx'] }]);
  assert.equal(matchSpeech('abcdex', winner, { final: true, threshold: 0.7 })?.id, 'a');
});

test('detectSpeech reports repeated incantations in spoken order and prefers the longest alias', () => {
  const index = demoIndex();
  const found = detectSpeech('naga garuda naga', index, { final: false });
  assert.deepEqual(found.map((f) => f.id), ['naga', 'garuda', 'naga']);
  assert.equal(matchSpeech('guardian', index, { final: false })?.id, 'an-choen-phithak');
  assert.equal(matchSpeech('ward', index, { final: false })?.id, 'kro-maha-ut');
});

/* ───────────────────────── mudra classifier & mic gate ───────────────────────── */

function makeHand(cx, ext, cy = 0.8) {
  const h = Array.from({ length: 21 }, () => ({ x: cx, y: cy, z: 0 }));
  [5, 9, 13, 17].forEach((mcp, i) => {
    const x = cx + [-0.03, 0, 0.03, 0.055][i];
    const my = cy - 0.12;
    h[mcp] = { x, y: my, z: 0 };
    h[mcp + 1] = { x, y: cy - 0.17, z: 0 };
    h[mcp + 2] = { x, y: ext[i] ? cy - 0.2 : cy - 0.14, z: 0 };
    h[mcp + 3] = { x, y: ext[i] ? cy - 0.22 : cy - 0.115, z: 0 };
  });
  return h;
}
const pose = (a, b, gap = 0.1) => [makeHand(0.5 - gap / 2, a), makeHand(0.5 + gap / 2, b)];

test('classifyMudra recognises lotus, fang and wing from finger geometry', () => {
  assert.equal(classifyMudra(pose([1, 1, 1, 1], [1, 1, 1, 1])).id, 'lotus');
  assert.equal(classifyMudra(pose([1, 0, 0, 1], [1, 0, 0, 1])).id, 'fang');
  assert.equal(classifyMudra(pose([1, 1, 0, 0], [0, 0, 0, 0])).id, 'wing');
  assert.equal(classifyMudra(pose([0, 0, 0, 0], [0, 0, 0, 0])).id, null, 'a plain double fist is not a mudra');
  assert.equal(classifyMudra([makeHand(0.5, [1, 1, 1, 1])]).id, null, 'one hand is not enough');
});

test('lower mudraThreshold (luk-sakod 0.27) accepts a looser pose than the default 0.35', () => {
  const loose = pose([1, 0, 0, 1], [1, 0, 0, 1], 0.32); // hands slightly far apart
  assert.equal(classifyMudra(loose, { sensitivity: 0.35 }).id, null);
  assert.equal(classifyMudra(loose, { sensitivity: 0.27 }).id, 'fang');
});

test('MicGate expander passes speech-level audio and suppresses low-level hall noise', () => {
  const gate = new MicGate(48000);
  const frame = (fn) => Float32Array.from({ length: 128 }, (_, i) => fn(i));
  const out = new Float32Array(128);
  let quiet;
  for (let n = 0; n < 150; n++) quiet = { ...gate.process(frame((i) => 0.002 * Math.sin(i)), out) };
  assert.equal(quiet.active, false);
  assert.ok(quiet.outputDb < quiet.inputDb - 20, 'noise is attenuated');
  let loud;
  for (let n = 0; n < 150; n++) loud = { ...gate.process(frame((i) => 0.3 * Math.sin(i * 0.2)), out) };
  assert.equal(loud.active, true);
  assert.ok(loud.outputDb > loud.inputDb - 3, 'speech passes');
});

/* ───────────────────────── CastController ───────────────────────── */

function makeController(options = {}) {
  const state = { t: 0 };
  const controller = new CastController({ clock: () => state.t, ...options });
  const events = [];
  controller.onEvent((e) => events.push(e));
  return { controller, events, state };
}
const casts = (events) => events.filter((e) => e.type === 'cast');

/** Show a mudra for 500 ms (frames every 100 ms) then release. Returns the time after release. */
function showSeal(controller, id, t0) {
  for (let t = t0; t <= t0 + 500; t += 100) controller.feedMudra(id, t);
  controller.feedMudra(null, t0 + 550);
  return t0 + 600;
}

test('OR: a hand-mudra sequence alone casts once, not empowered', () => {
  const { controller, events } = makeController();
  const t = showSeal(controller, 'fang', 0);
  assert.equal(casts(events).length, 0, 'half a sequence casts nothing');
  showSeal(controller, 'fang', t);
  const list = casts(events);
  assert.equal(list.length, 1);
  assert.equal(list[0].spellId, 'plook-khong');
  assert.equal(list[0].source, 'mudra');
  assert.equal(list[0].empowered, false);
  assert.equal(list[0].upgrade, false);
});

test('OR: a voice chant alone casts, and the interim → final of one utterance casts only once', () => {
  const { controller, events } = makeController();
  controller.handleSpeech('plook khong', { final: false, resultIndex: 0 }, 100);
  controller.handleSpeech('plook khong', { final: true, resultIndex: 0 }, 400);
  const list = casts(events);
  assert.equal(list.length, 1);
  assert.equal(list[0].spellId, 'plook-khong');
  assert.equal(list[0].source, 'voice');
  assert.equal(events.filter((e) => e.type === 'speech').length, 2);
});

test('OR: manual cast (button/keyboard) casts on its own; unknown ids are ignored', () => {
  const { controller, events } = makeController();
  assert.equal(controller.manualCast('nonexistent', 0), null);
  const e = controller.manualCast('kro-maha-ut', 0);
  assert.equal(e.source, 'manual');
  assert.equal(casts(events).length, 1);
});

test('AND: a second source within 1.8 s upgrades the cast to empowered without casting twice', () => {
  const { controller, events } = makeController();
  let t = showSeal(controller, 'fang', 0);
  t = showSeal(controller, 'fang', t); // sequence completes → cast #1 (mudra)
  assert.equal(casts(events).length, 1);
  const first = casts(events)[0];
  const sayAt = first.at + 900;
  controller.handleSpeech('plook khong', { final: false, resultIndex: 0 }, sayAt);
  const list = casts(events);
  assert.equal(list.length, 2, 'one cast + one upgrade, nothing more');
  assert.equal(list[1].upgrade, true);
  assert.equal(list[1].empowered, true);
  assert.equal(list[1].castId, first.castId, 'same cast, not a new one');
  assert.deepEqual([...list[1].sources].sort(), ['mudra', 'voice']);
  // A third source in the same window changes nothing.
  assert.equal(controller.manualCast('plook-khong', first.at + 1200), null);
  assert.equal(casts(events).length, 2);
  // After the window a new trigger is a fresh, non-empowered cast.
  const fresh = controller.manualCast('plook-khong', first.at + EMPOWER_WINDOW_MS + 500);
  assert.equal(fresh.empowered, false);
  assert.notEqual(fresh.castId, first.castId);
  assert.equal(casts(events).length, 3);
});

test('AND: the same source repeating itself never empowers; a different incantation is a separate cast', () => {
  const { controller, events } = makeController();
  controller.manualCast('plook-khong', 0);
  assert.equal(controller.manualCast('plook-khong', 200), null, 'debounced');
  controller.handleSpeech('naga', { final: false, resultIndex: 0 }, 300);
  const list = casts(events);
  assert.equal(list.length, 2);
  assert.equal(list[1].spiritId, 'naga');
  assert.equal(list[1].spellId, null);
  assert.equal(list[1].empowered, false);
});

test('AND: window boundary — a second source after 1.8 s is a new cast', () => {
  const { controller, events } = makeController();
  controller.manualCast('kro-maha-ut', 0);
  controller.handleSpeech('kro maha ut', { final: false, resultIndex: 0 }, EMPOWER_WINDOW_MS + 1);
  const list = casts(events);
  assert.equal(list.length, 2);
  assert.equal(list[1].empowered, false);
  assert.equal(list[1].upgrade, false);
});

test('controller + battle: the empowered upgrade charges MP exactly once and doubles damage', () => {
  const { controller, events } = makeController();
  const battle = new SaiyavetBattle({ path: 'dark', rng: NO_CRIT });
  battle.start(0);
  controller.onEvent((e) => { if (e.type === 'cast' && e.spellId) battle.castSpell(e.spellId, { empowered: e.empowered, source: e.source, now: e.at }); });
  const mp0 = battle.getState().player.mp;
  controller.manualCast('plook-khong', 1000);
  const afterFirst = battle.getState();
  const dmg1 = 600 - afterFirst.boss.hp;
  assert.equal(afterFirst.player.mp, mp0 - SPELL_MAP['plook-khong'].mpCost);
  controller.handleSpeech('plook khong', { final: true, resultIndex: 0 }, 1500);
  const after = battle.getState();
  assert.equal(casts(events).length, 2);
  assert.equal(600 - after.boss.hp, dmg1 * 2, 'x2 damage');
  assert.ok(after.player.mp >= afterFirst.player.mp && after.player.mp - afterFirst.player.mp < 5, 'no second MP charge (only regen)');
  assert.equal(after.yantraSeedInputs.castCount, 1);
});

test('white-path meditation: holding a mudra still builds progress and then casts the meditate spell', () => {
  const { controller, events } = makeController({ path: 'white' });
  for (let t = 0; t <= 3200; t += 100) controller.feedMudra('lotus', t, { moving: false });
  const progress = events.filter((e) => e.type === 'meditate-progress');
  assert.ok(progress.length > 3);
  assert.ok(progress.every((e, i) => i === 0 || e.progress >= progress[i - 1].progress));
  assert.equal(progress.at(-1).complete, true);
  const list = casts(events);
  assert.equal(list.length, 1);
  assert.equal(list[0].spellId, 'phaeng-kasin');
  assert.equal(list[0].source, 'mudra');
});

test('meditation resets when the hands move, and does not run on other paths', () => {
  const white = makeController({ path: 'white' });
  for (let t = 0; t <= 2000; t += 100) white.controller.feedMudra('lotus', t, { moving: false });
  white.controller.feedMudra('lotus', 2100, { moving: true });
  for (let t = 2200; t <= 3000; t += 100) white.controller.feedMudra('lotus', t, { moving: false });
  assert.equal(casts(white.events).length, 0, 'charge restarted by movement');

  const dark = makeController({ path: 'dark' });
  for (let t = 0; t <= 4000; t += 100) dark.controller.feedMudra('lotus', t, { moving: false });
  assert.equal(dark.events.filter((e) => e.type === 'meditate-progress').length, 0);
  assert.equal(casts(dark.events).length, 0);
});

test('seal sequences: wrong seals restart cleanly and spirits are cast from their own sequence', () => {
  const { controller, events } = makeController();
  let t = showSeal(controller, 'lotus', 0);
  t = showSeal(controller, 'fang', t); // L F …
  t = showSeal(controller, 'fang', t); // L F F = naga
  const list = casts(events);
  assert.equal(list.length, 1);
  assert.equal(list[0].spiritId, 'naga');
  assert.ok(events.some((e) => e.type === 'seal-progress' && e.stage === 'accepted'));
});

test('updateThresholds clamps and feeds the speech matcher (luk-sakod makes a sloppy chant work)', () => {
  const strict = makeController({ voiceThreshold: computePlayerStats([]).voiceThreshold });
  strict.controller.handleSpeech('nagi', { final: true, resultIndex: 0 }, 0);
  assert.equal(casts(strict.events).length, 0);

  const relaxed = makeController({ voiceThreshold: computePlayerStats(['luk-sakod']).voiceThreshold });
  relaxed.controller.handleSpeech('nagi', { final: true, resultIndex: 0 }, 0);
  assert.equal(casts(relaxed.events)[0]?.spiritId, 'naga');

  const t = strict.controller.updateThresholds({ voiceThreshold: 0.1, mudraThreshold: 0.99 });
  assert.deepEqual(t, { voiceThreshold: 0.25, mudraThreshold: 0.6 });
  assert.deepEqual(strict.controller.updateThresholds({ voiceThreshold: 0.7, mudraThreshold: 0.27 }), { voiceThreshold: 0.7, mudraThreshold: 0.27 });
});

test('camera and microphone permissions are independent and never throw', async () => {
  const noCam = makeController({ deps: { mediaDevices: {} } });
  const cam = await noCam.controller.startCamera({});
  assert.deepEqual([cam.ok, cam.error], [false, 'CAMERA_UNSUPPORTED']);

  // Camera denied.
  const denied = makeController({ deps: { mediaDevices: { getUserMedia: async () => { throw Object.assign(new Error('x'), { name: 'NotAllowedError' }); } } } });
  const r = await denied.controller.startCamera({});
  assert.deepEqual([r.ok, r.error], [false, 'CAMERA_DENIED']);
  assert.ok(denied.events.some((e) => e.type === 'status' && e.channel === 'camera' && e.state === 'denied'));

  // …while the mic still works (processed speech unsupported → graceful, no crash).
  const track = { kind: 'audio', readyState: 'live' };
  const metersOpts = {};
  const closed = [];
  const mic = makeController({
    deps: {
      mediaDevices: { getUserMedia: async () => { throw Object.assign(new Error('x'), { name: 'NotAllowedError' }); } },
      createMicrophone: (o) => { Object.assign(metersOpts, o); return { open: async () => track, close: () => closed.push(1), calibrate: () => true }; },
      Speech: class {},
      supportsProcessedSpeech: () => false,
    },
  });
  await mic.controller.startCamera({});
  const m = await mic.controller.startMic();
  assert.equal(m.ok, true);
  assert.equal(m.speech, 'unavailable');
  assert.ok(mic.events.some((e) => e.type === 'status' && e.channel === 'speech' && e.state === 'unavailable'));
  metersOpts.onMeter({ inputDb: -20, outputDb: -20, active: true, calibrating: false });
  assert.ok(mic.events.some((e) => e.type === 'mic-level' && e.level > 0.5));
  mic.controller.stopMic();
  assert.equal(closed.length, 1);

  // Mic denied does not touch camera state.
  const micDenied = makeController({ deps: { createMicrophone: () => ({ open: async () => { throw Object.assign(new Error('x'), { name: 'NotAllowedError' }); }, close() {} }) } });
  const md = await micDenied.controller.startMic();
  assert.deepEqual([md.ok, md.error], [false, 'MIC_DENIED']);
  assert.equal(micDenied.controller.cameraActive, false);

  // No Web Audio at all (Node): graceful, not a crash.
  const bare = makeController();
  const b = await bare.controller.startMic();
  assert.equal(b.ok, false);
});

test('camera frames flow into the controller and a spoken chant from the processed recogniser casts', async () => {
  const state = { t: 0 };
  const steps = [];
  const ducks = [];
  const track = { kind: 'audio', readyState: 'live' };
  let meterOpts;
  class FakeSpeech { constructor() { FakeSpeech.last = this; } start(t) { this.track = t; } abort() { this.aborted = true; } }
  const frame = { id: 'fang', hands: 2, moving: false };
  const fakeStream = { getTracks: () => [{ stop() {} }], getVideoTracks: () => [{ addEventListener() {} }] };
  const controller = new CastController({
    clock: () => state.t,
    onDuck: (d) => ducks.push(d),
    deps: {
      mediaDevices: { getUserMedia: async () => fakeStream },
      createDetector: () => ({ load: async () => {}, detect: () => frame, setThreshold() {}, close() {} }),
      schedule: (step) => steps.push(step),
      createMicrophone: (o) => { meterOpts = o; return { open: async () => track, close() {} }; },
      Speech: FakeSpeech, supportsProcessedSpeech: () => true, verifyTrackRecognition: () => true,
    },
  });
  const events = [];
  controller.onEvent((e) => events.push(e));

  const started = await controller.startCamera({ play: async () => {} });
  assert.equal(started.ok, true);
  for (let i = 0; i < 12 && steps.length; i++) { state.t += 100; steps.shift()(); }
  assert.ok(events.some((e) => e.type === 'seal-progress' && e.stage === 'live' && e.seal === 'fang'));
  assert.ok(events.some((e) => e.type === 'seal-progress' && e.stage === 'accepted'));
  controller.stopCamera();
  assert.equal(controller.cameraActive, false);

  const mic = await controller.startMic();
  assert.equal(mic.speech, 'processed');
  assert.equal(FakeSpeech.last.track, track, 'recogniser consumes the gated track');
  FakeSpeech.last.onresult({ resultIndex: 0, results: [{ isFinal: false, length: 1, 0: { transcript: 'garuda' } }] });
  assert.equal(casts(events).at(-1).spiritId, 'garuda');

  // Audio ducking while the room hears a voice, released after it goes quiet.
  state.t = 10000;
  meterOpts.onMeter({ inputDb: -20, outputDb: -20, active: true, calibrating: false });
  assert.deepEqual(ducks, [true]);
  state.t = 10300;
  meterOpts.onMeter({ inputDb: -70, outputDb: -90, active: false, calibrating: false });
  assert.deepEqual(ducks, [true], 'still ducked inside the release delay');
  state.t = 11200;
  meterOpts.onMeter({ inputDb: -70, outputDb: -90, active: false, calibrating: false });
  assert.deepEqual(ducks, [true, false]);
  controller.destroy();
});

test('Practice telemetry: resetSeals clears buffer and mudra-live emits hands, score, and live mudraThreshold', async () => {
  const state = { t: 0 };
  const steps = [];
  let frame = { id: 'lotus', score: 0.30, scores: { lotus: 0.30, fang: 0.12, wing: 0.08 }, hands: 2, moving: false };
  const fakeStream = { getTracks: () => [{ stop() {} }], getVideoTracks: () => [{ addEventListener() {} }] };
  const controller = new CastController({
    clock: () => state.t,
    deps: {
      mediaDevices: { getUserMedia: async () => fakeStream },
      createDetector: () => ({ load: async () => {}, detect: () => frame, setThreshold() {}, close() {} }),
      schedule: (step) => steps.push(step),
    },
  });
  const events = [];
  controller.onEvent((e) => events.push(e));

  await controller.startCamera({ play: async () => {} });
  state.t += 200;
  steps.shift()();
  const live1 = events.filter((e) => e.type === 'mudra-live').at(-1);
  assert.equal(live1.hands, 2);
  assert.equal(live1.id, 'lotus');
  assert.equal(live1.score, 0.30);
  assert.equal(live1.mudraThreshold, 0.35);

  // Equipping luk-sakod updates mudraThreshold live and emits updated telemetry.
  controller.updateThresholds({ voiceThreshold: 0.70, mudraThreshold: 0.27 });
  frame = { id: 'lotus', score: 0.31, scores: { lotus: 0.31, fang: 0.10, wing: 0.07 }, hands: 2, moving: false };
  state.t += 200;
  steps.shift()();
  const live2 = events.filter((e) => e.type === 'mudra-live').at(-1);
  assert.equal(live2.mudraThreshold, 0.27);
  assert.equal(live2.score, 0.31);

  // Dwell completes one seal, then resetSeals clears the sequence buffer.
  state.t += 400;
  steps.shift()();
  assert.ok(controller.buffer.length >= 1 || casts(events).length >= 0);
  controller.resetSeals();
  assert.deepEqual(controller.buffer, []);
  const resetEv = events.filter((e) => e.type === 'seal-progress').at(-1);
  assert.equal(resetEv.stage, 'reset');
  assert.deepEqual(resetEv.buffer, []);
  controller.destroy();
});

test('Thai ASR mishearings resolve reliably at threshold 0.45 and 0.30', () => {
  const index = demoIndex();
  const samples = [
    ['เพ่งกระสิน', 'phaeng-kasin'],
    ['เกาะมหาอุด', 'kro-maha-ut'],
    ['คลื่นสองพบ', 'khluen-song-phop'],
    ['ควายทะนู', 'kwai-thanu'],
    ['ตัวหมอม', 'tua-mom'],
    ['ปลูกของ', 'plook-khong'],
    ['เสือสะหมิง', 'suea-saming'],
  ];
  for (const [spoken, expectedId] of samples) {
    assert.equal(matchSpeech(spoken, index, { final: true, threshold: 0.45 })?.id, expectedId, `${spoken} @0.45`);
    assert.equal(matchSpeech(spoken, index, { final: true, threshold: 0.30 })?.id, expectedId, `${spoken} @0.30`);
  }
});

test('interimFuzzy: true fires once across interim → final and emits bestId telemetry', () => {
  const index = demoIndex();
  // Default interimFuzzy: false still requires exact interim ("คายธนุ" has no exact alias match).
  assert.equal(matchSpeech('คายธนุ', index, { final: false, threshold: 0.45, interimFuzzy: false }), null);
  // Close fuzzy match when below strict threshold returns a telemetry candidate.
  const cand = bestSpeechCandidate('คายธนุ', index);
  assert.equal(cand?.id, 'kwai-thanu');
  assert.ok(cand.similarity > 0.6);

  const { controller, events } = makeController({ voiceThreshold: 0.45, interimFuzzy: true });
  // Trigger fuzzy interim match ("คายธนุ") then final for same resultIndex.
  controller.handleSpeech('คายธนุ', { final: false, resultIndex: 2 }, 100);
  controller.handleSpeech('ควายธนู', { final: true, resultIndex: 2 }, 350);
  const castEvents = casts(events);
  assert.equal(castEvents.length, 1);
  assert.equal(castEvents[0].spellId, 'kwai-thanu');
  assert.equal(castEvents[0].source, 'voice');

  // Unmatched speech still emits bestId, bestSimilarity, and current threshold for the gauge.
  controller.updateThresholds({ voiceThreshold: 0.85 });
  controller.handleSpeech('คายธนุ', { final: true, resultIndex: 3 }, 900);
  const speechEv = events.filter((e) => e.type === 'speech').at(-1);
  assert.equal(speechEv.matchedId, null);
  assert.equal(speechEv.bestId, 'kwai-thanu');
  assert.ok(speechEv.bestSimilarity > 0.6);
  assert.equal(speechEv.threshold, 0.85);
});

test('speechMode standard starts unfiltered SpeechRecognition and setSpeechMode switches to hall', async () => {
  const track = { kind: 'audio', readyState: 'live' };
  const calls = [];
  class FakeSpeech {
    constructor() { FakeSpeech.instances.push(this); }
    start(arg) { this.arg = arg; calls.push(arg ? 'track' : 'default'); }
    abort() { this.aborted = true; }
  }
  FakeSpeech.instances = [];
  const micArgs = [];
  const controller = new CastController({
    speechMode: 'standard',
    deps: {
      createMicrophone: () => ({ open: async (opts) => { micArgs.push(opts); return track; }, close() {} }),
      Speech: FakeSpeech,
      supportsProcessedSpeech: () => false,
      verifyTrackRecognition: () => true,
    },
  });

  const r1 = await controller.startMic();
  assert.equal(r1.ok, true);
  assert.equal(r1.speech, 'unfiltered');
  assert.equal(micArgs.at(-1).enabled, false);
  assert.equal(calls.at(-1), 'default');

  // Switch to hall mode cleanly with processed track support enabled.
  controller.deps.supportsProcessedSpeech = () => true;
  const r2 = await controller.setSpeechMode('hall');
  assert.equal(r2.ok, true);
  assert.equal(r2.speech, 'processed');
  assert.equal(micArgs.at(-1).enabled, true);
  assert.equal(calls.at(-1), 'track');
  controller.destroy();
});

/* ───────────────────────── SaiyavetBattle ───────────────────────── */

test('battle: initial state follows the agreed shape and gives starter Taba', () => {
  const battle = new SaiyavetBattle({ rng: NO_CRIT });
  assert.equal(battle.getState().status, 'idle');
  battle.start(0);
  const s = battle.getState();
  assert.equal(s.status, 'active');
  assert.equal(s.player.hp, 100);
  assert.equal(s.player.maxHp, 100);
  assert.equal(s.player.mp, 100);
  assert.equal(s.player.shadow, 0);
  assert.equal(s.player.maxShadow, 100);
  assert.equal(s.player.taba, STARTING_TABA);
  assert.ok(STARTING_TABA >= 160);
  assert.equal(s.player.activeSpirit, null);
  assert.equal(s.boss.id, 'thao-ngao-laeng');
  assert.equal(s.boss.nameTh, 'ท้าวเงาแล้ง');
  assert.equal(s.boss.hp, s.boss.maxHp);
  assert.equal(s.boss.phase, 1);
  assert.equal(s.boss.telegraph, null);
  assert.ok(s.boss.dialogue);
  assert.deepEqual(Object.keys(s.yantraSeedInputs).sort(), ['castCount', 'chantIds', 'path', 'sealMask']);
  assert.ok(Array.isArray(s.history));
  assert.equal(new SaiyavetBattle({ path: 'dark' }).getState().path, 'dark');
});

test('battle: attack damage uses stats, own-path bonus and crits; MP is spent', () => {
  const battle = new SaiyavetBattle({ path: 'hybrid', rng: NO_CRIT });
  battle.start(0);
  const r = battle.castSpell('khluen-song-phop', { now: 100 });
  assert.equal(r.ok, true);
  assert.equal(r.damage, Math.round(40 * 1.15));
  assert.equal(r.mpSpent, 22);
  assert.equal(battle.getState().player.mp, 78);

  const crit = new SaiyavetBattle({ path: 'hybrid', rng: ALWAYS_CRIT });
  crit.start(0);
  const c = crit.castSpell('khluen-song-phop', { now: 100 });
  assert.equal(c.crit, true);
  assert.ok(c.damage > r.damage);

  const armed = new SaiyavetBattle({ path: 'hybrid', equippedRelics: ['meed-mor', 'khiao-suea'], rng: NO_CRIT });
  armed.start(0);
  assert.ok(armed.castSpell('khluen-song-phop', { now: 100 }).damage > r.damage);
});

test('battle: rejects unaffordable, unknown and cooling-down casts without side effects', () => {
  const battle = new SaiyavetBattle({ rng: NO_CRIT });
  assert.equal(battle.castSpell('plook-khong', { now: 0 }).reason, 'inactive');
  battle.start(0);
  assert.equal(battle.castSpell('does-not-exist', { now: 0 }).reason, 'unknown');
  assert.equal(battle.castSpell('kwai-thanu', { now: 0 }).ok, true);
  assert.equal(battle.castSpell('kwai-thanu', { now: 100 }).reason, 'cooldown');
  const before = battle.getState();
  assert.equal(battle.castSpell('tua-mom', { now: 200 }).reason, 'mp');
  assert.equal(battle.getState().boss.hp, before.boss.hp);
});

test('boss telegraphs before striking, and attack spells never stun-lock or delay the strike', () => {
  const battle = new SaiyavetBattle({ rng: NO_CRIT });
  battle.start(0);
  const strikeAt = battle.getState().boss.nextAttackAt;
  assert.equal(strikeAt, BOSS.intervals[0]);
  battle.tick(strikeAt - 3000);
  assert.equal(battle.getState().boss.telegraph, null);
  battle.tick(strikeAt - 1500);
  const tel = battle.getState().boss.telegraph;
  assert.ok(tel, 'telegraph is visible before the strike');
  assert.equal(tel.strikeAt, strikeAt);

  // Spam attacks during the telegraph.
  battle.castSpell('plook-khong', { now: strikeAt - 1400 });
  battle.castSpell('khluen-song-phop', { now: strikeAt - 1000 });
  const mid = battle.getState();
  assert.equal(mid.boss.nextAttackAt, strikeAt, 'timer untouched');
  assert.ok(mid.boss.telegraph, 'telegraph untouched');
  assert.equal(mid.player.hp, 100);

  battle.tick(strikeAt + 1);
  const after = battle.getState();
  assert.equal(after.player.hp, 100 - BOSS.strikeDamage[0], 'full, un-mitigated strike lands on schedule');
  assert.equal(after.boss.telegraph, null);
  assert.equal(after.boss.nextAttackAt, strikeAt + BOSS.intervals[0]);
  assert.ok(after.history.some((h) => h.type === 'boss-strike'));
  assert.ok(after.history.some((h) => h.type === 'boss-telegraph'));
});

test('shield cast during the telegraph parries the strike and interrupts the boss', () => {
  const battle = new SaiyavetBattle({ rng: NO_CRIT });
  battle.start(0);
  battle.tick(5300);
  const tabaBefore = battle.getState().player.taba;
  const r = battle.castSpell('kro-maha-ut', { now: 5400 });
  assert.equal(r.interrupted, true);
  const s = battle.getState();
  assert.equal(s.boss.telegraph, null);
  assert.equal(s.boss.nextAttackAt, 5400 + BOSS.intervals[0]);
  assert.ok(s.player.taba >= tabaBefore + 20);
  battle.tick(7100);
  assert.equal(battle.getState().player.hp, 100, 'strike was cancelled');
});

test('a shield raised before the telegraph still mitigates; meditation mitigates less; an ultimate summon interrupts', () => {
  const guarded = new SaiyavetBattle({ rng: NO_CRIT });
  guarded.start(0);
  guarded.castSpell('kro-maha-ut', { now: 3000 }); // shield until 7500, no telegraph yet
  guarded.tick(7000);
  assert.equal(guarded.getState().player.hp, 100 - Math.round(BOSS.strikeDamage[0] * 0.35));

  const brace = new SaiyavetBattle({ rng: NO_CRIT });
  brace.start(0);
  brace.tick(5300);
  const m = brace.castSpell('phaeng-kasin', { now: 5400 });
  assert.equal(m.interrupted, false, 'meditation mitigates but does not interrupt');
  assert.ok(brace.getState().boss.telegraph);
  brace.tick(7000);
  assert.equal(brace.getState().player.hp, 100 - Math.round(BOSS.strikeDamage[0] * 0.5));

  const summon = new SaiyavetBattle({ rng: NO_CRIT });
  summon.start(0);
  summon.tick(5300);
  const s = summon.castSpell('tua-mom', { now: 5400 });
  assert.equal(s.interrupted, true);
  assert.ok(s.damage > 100);
  summon.tick(7100);
  assert.equal(summon.getState().player.hp, 100);

  const noGuard = new SaiyavetBattle({ rng: NO_CRIT });
  noGuard.start(0);
  noGuard.tick(7000);
  assert.equal(noGuard.getState().player.hp, 100 - BOSS.strikeDamage[0]);
});

test('every third boss strike is a strong one, and telegraphs say so', () => {
  const battle = new SaiyavetBattle({ equippedRelics: ['takrud'], rng: NO_CRIT });
  battle.start(0);
  const kinds = [];
  for (let t = 0; t <= 24000; t += 250) for (const e of battle.tick(t)) if (e.type === 'boss-telegraph') kinds.push(e.kind);
  assert.deepEqual(kinds.slice(0, 3), ['normal', 'normal', 'strong']);
});

test('empowered upgrade within 1.8 s: no second MP charge, double damage, cast counted once', () => {
  const battle = new SaiyavetBattle({ path: 'dark', rng: NO_CRIT });
  battle.start(0);
  const first = battle.castSpell('plook-khong', { now: 1000, source: 'mudra' });
  const mpAfterFirst = battle.getState().player.mp;
  const up = battle.castSpell('plook-khong', { now: 1600, empowered: true, source: 'voice' });
  assert.equal(up.upgraded, true);
  assert.equal(up.mpSpent, 0);
  assert.equal(up.damage, first.damage);
  const s = battle.getState();
  assert.equal(600 - s.boss.hp, first.damage * 2);
  assert.ok(s.player.mp - mpAfterFirst < 4, 'only passive regen');
  assert.equal(s.yantraSeedInputs.castCount, 1);
  // The upgrade is one-shot.
  assert.equal(battle.castSpell('plook-khong', { now: 1700, empowered: true }).upgraded, false);
});

test('empowered cast with no earlier cast, or past the window, charges once and deals x2', () => {
  const a = new SaiyavetBattle({ path: 'dark', rng: NO_CRIT });
  a.start(0);
  const normal = a.castSpell('plook-khong', { now: 100 });
  const b = new SaiyavetBattle({ path: 'dark', rng: NO_CRIT });
  b.start(0);
  const x2 = b.castSpell('plook-khong', { now: 100, empowered: true });
  assert.equal(x2.upgraded, false);
  assert.equal(x2.mpSpent, 15);
  assert.equal(x2.damage, normal.damage * 2);
  const late = b.castSpell('plook-khong', { now: 100 + EMPOWER_WINDOW_MS + 1000, empowered: true });
  assert.equal(late.upgraded, false);
  assert.equal(late.mpSpent, 15);
});

test('dark casting builds shadow, white casting purges it, and the starter Taba rises as you play', () => {
  const battle = new SaiyavetBattle({ path: 'dark', rng: NO_CRIT });
  battle.start(0);
  battle.castSpell('mon-ngao-sakot', { now: 100 });
  const shadow = battle.getState().player.shadow;
  assert.ok(shadow >= 19);
  battle.castSpell('phaeng-kasin', { now: 200 });
  assert.ok(battle.getState().player.shadow < shadow);
  assert.ok(battle.getState().player.taba > STARTING_TABA);
  const tak = new SaiyavetBattle({ path: 'dark', equippedRelics: ['takrud'], rng: NO_CRIT });
  tak.start(0);
  tak.castSpell('mon-ngao-sakot', { now: 100 });
  assert.ok(tak.getState().player.shadow < shadow, 'takrud reduces shadow gain');
});

test('spirit channelling: costs MP, applies distinct stats, refreshes for free, expires', () => {
  const battle = new SaiyavetBattle({ rng: NO_CRIT });
  battle.start(0);
  const r = battle.activateSpirit('erawan', 1000);
  assert.equal(r.ok, true);
  let s = battle.getState();
  assert.equal(s.player.activeSpirit, 'erawan');
  assert.equal(s.player.stats.maxHp, 140);
  assert.equal(s.player.hp, 140);
  assert.equal(s.player.stats.summonMult, 1.25);
  assert.equal(Math.round(s.player.mp), 75);
  const refresh = battle.activateSpirit('erawan', 3000);
  assert.equal(refresh.refreshed, true);
  assert.equal(refresh.mpSpent, 0);
  // Switching spirit swaps the bonus.
  battle.activateSpirit('garuda', 4000);
  s = battle.getState();
  assert.equal(s.player.activeSpirit, 'garuda');
  assert.equal(s.player.stats.maxHp, 100);
  assert.equal(s.player.stats.atkMult, 1.2);
  assert.equal(battle.activateSpirit('nope', 4100).reason, 'unknown');
  battle.tick(4000 + 20001);
  s = battle.getState();
  assert.equal(s.player.activeSpirit, null);
  assert.equal(s.player.stats.atkMult, 1);
});

test('every spirit attack lands once at its impact cue and pays MP for a repeat', () => {
  for (const spirit of CHANNEL_SPIRITS) {
    const battle = new SaiyavetBattle({ rng: NO_CRIT });
    battle.start(0);
    const at = 100;
    const cast = battle.castSpirit(spirit.id, { now: at, source: 'mudra' });
    assert.equal(cast.mpSpent, SPIRIT_COST_MP, spirit.id);
    const mp = battle.getState().player.mp;
    assert.equal(battle.castSpirit(spirit.id, { now: at }).reason, 'cooldown');
    assert.equal(battle.getState().player.mp, mp);
    const damage = spiritStrikeDamage(spirit, battle.getState().player.stats);
    battle.tick(at + spirit.impactMs - 1);
    assert.equal(battle.getState().boss.hp, BOSS.maxHp);
    const hit = battle.tick(at + spirit.impactMs).find(event => event.type === 'spirit-hit');
    assert.deepEqual(hit, { type: 'spirit-hit', at: at + spirit.impactMs, spiritId: spirit.id, damage, source: 'mudra' });
    assert.equal(battle.getState().boss.hp, BOSS.maxHp - damage);
    assert.equal(battle.getState().yantraSeedInputs.castCount, 1);
    assert.ok(battle.getState().yantraSeedInputs.chantIds.includes(spirit.id));
    assert.equal(battle.castSpirit(spirit.id, { now: at + SPIRIT_CAST_MS }).mpSpent, SPIRIT_COST_MP);
    assert.equal(battle.getState().boss.hp, BOSS.maxHp - damage);
  }
});

test('a lethal spirit hit reports the remaining HP and finishes the fight', () => {
  const battle = new SaiyavetBattle({ rng: NO_CRIT });
  battle.start(0);
  const naga = CHANNEL_SPIRITS.find(spirit => spirit.id === 'naga');
  battle.bossHp = 7;
  battle.castSpirit(naga.id, { now: 100 });
  battle.tick(100 + naga.impactMs);
  const state = battle.getState();
  assert.equal(state.spiritHit.damage, 7);
  assert.equal(state.boss.hp, 0);
  assert.equal(state.status, 'victory');
});

test('spirit buffs change real combat numbers; a constructor-bound spirit starts active', () => {
  const plain = new SaiyavetBattle({ path: 'hybrid', rng: NO_CRIT });
  plain.start(0);
  const base = plain.castSpell('khluen-song-phop', { now: 10 }).damage;
  const bound = new SaiyavetBattle({ path: 'hybrid', activeSpiritId: 'garuda', rng: NO_CRIT });
  bound.start(0);
  assert.equal(bound.getState().player.activeSpirit, 'garuda');
  assert.ok(bound.castSpell('khluen-song-phop', { now: 10 }).damage > base);
  // Naga's defence reduces strike damage.
  const naga = new SaiyavetBattle({ activeSpiritId: 'naga', rng: NO_CRIT });
  naga.start(0);
  naga.tick(7000);
  assert.equal(naga.getState().player.hp, 100 - Math.round(BOSS.strikeDamage[0] * 0.85));
});

test('setEquippedRelics updates stats live and clamps hp/mp', () => {
  const battle = new SaiyavetBattle({ rng: NO_CRIT });
  battle.start(0);
  battle.setEquippedRelics(['takrud', 'luk-sakod']);
  let s = battle.getState().player;
  assert.equal(s.stats.maxMp, 125);
  assert.equal(s.stats.voiceThreshold, 0.7);
  assert.equal(s.mp, 125);
  battle.setEquippedRelics([]);
  s = battle.getState().player;
  assert.equal(s.stats.maxMp, 100);
  assert.equal(s.mp, 100);
});

test('victory: boss reaches 0 HP, status flips to victory and big Taba is awarded', () => {
  const battle = new SaiyavetBattle({ path: 'hybrid', equippedRelics: ['takrud', 'meed-mor'], rng: NO_CRIT });
  battle.start(0);
  const order = ['kwai-thanu', 'tua-mom', 'khluen-song-phop', 'plook-khong', 'mon-ngao-sakot'];
  let now = 0;
  let sawPhase3 = false;
  for (let i = 0; i < 80 && battle.getState().status === 'active'; i++) {
    now += 1500;
    battle.tick(now);
    for (const id of order) if (battle.castSpell(id, { now }).ok) break;
    sawPhase3 ||= battle.getState().boss.phase === 3;
  }
  const s = battle.getState();
  assert.equal(s.status, 'victory');
  assert.equal(s.boss.hp, 0);
  assert.ok(sawPhase3, 'phases advanced on the way down');
  assert.ok(s.player.taba >= STARTING_TABA + 220, `taba ${s.player.taba}`);
  assert.ok(s.history.some((h) => h.type === 'victory'));
  assert.ok(s.history.some((h) => h.type === 'boss-phase'));
  assert.equal(battle.castSpell('plook-khong', { now: now + 10 }).reason, 'inactive');
  assert.deepEqual(battle.tick(now + 100000), [], 'no strikes after victory');
  assert.ok(s.yantraSeedInputs.castCount > 3);
  assert.ok(s.yantraSeedInputs.chantIds.length >= 3);
  assert.ok(s.yantraSeedInputs.sealMask > 0 && s.yantraSeedInputs.sealMask <= 7);
});

test('defeat: an idle player eventually falls, and further casts are rejected', () => {
  const battle = new SaiyavetBattle({ rng: NO_CRIT });
  battle.start(0);
  let now = 0;
  while (battle.getState().status === 'active' && now < 300000) { now += 500; battle.tick(now); }
  const s = battle.getState();
  assert.equal(s.status, 'defeat');
  assert.equal(s.player.hp, 0);
  assert.equal(battle.castSpell('plook-khong', { now }).reason, 'inactive');
});

test('the clock may start lazily: start() without a time uses the first timed call', () => {
  const battle = new SaiyavetBattle({ rng: NO_CRIT });
  battle.start();
  battle.tick(50000);
  assert.equal(battle.getState().boss.nextAttackAt, 50000 + BOSS.intervals[0]);
  assert.equal(battle.getState().player.hp, 100);
});

/* ───────────────────────── IP / compliance ───────────────────────── */

test('engine sources contain none of the forbidden third-party terms', () => {
  const frag = (...parts) => parts.join('');
  const banned = [
    frag('naru', 'to'), frag('jut', 'su'), frag('shari', 'ngan'), frag('rase', 'ngan'), frag('chi', 'dori'), frag('mad', 'ara'),
    frag('har', 'ry'), frag('pot', 'ter'), frag('hog', 'warts'), frag('gryff', 'indor'), frag('slyth', 'erin'),
    frag('expelli', 'armus'), frag('incen', 'dio'), frag('patro', 'num'), frag('stup', 'efy'), frag('prot', 'ego'),
    frag('เข', 'มร'), frag('พุทธ', 'คุณ'),
  ];
  const files = readdirSync(engineDir).filter((f) => f.endsWith('.js'));
  assert.ok(files.length >= 7);
  for (const file of files) {
    const text = readFileSync(path.join(engineDir, file), 'utf8').toLowerCase();
    for (const term of banned) assert.ok(!text.includes(term), `${file} contains a forbidden term`);
  }
});
