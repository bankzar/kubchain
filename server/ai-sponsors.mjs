// ไสยเวทย์ (SAIYAVET) — sponsor AI integrations with deterministic fallbacks.
//
//  • Tencent Cloud TokenHub (OpenAI-compatible chat completions): boss tactics + trial lore.
//  • ElevenLabs text-to-speech proxy: boss voice lines.
//
// Each AI call has a strict timeout. Every AI output goes through safety-filter.mjs, and every
// failure, timeout or blocked output falls back to deterministic, pre-written original content,
// so the game never depends on a third party being up.

import { checkText, filterAiText } from './safety-filter.mjs';

export const TENCENT_DEFAULT_URL = 'https://tokenhub-intl.tencentcloudmaas.com/v1/chat/completions';
export const ELEVENLABS_DEFAULT_URL = 'https://api.elevenlabs.io/v1/text-to-speech';

export const STRATEGIES = Object.freeze([
  'steady-pressure', 'break-guard', 'counter-stance', 'bait-and-punish', 'shadow-eclipse', 'desperate-frenzy',
]);
export const VOICE_CUES = Object.freeze(['growl', 'laugh', 'hiss', 'whisper', 'roar']);

/** Original taunts written for SAIYAVET's own boss, ท้าวเงาแลง (Lord of Dusk Shadows). */
const TAUNTS = {
  'steady-pressure': ['เงาแลงยังไม่หมดแรง เจ้าจะทนได้อีกนานเท่าใด', 'ทุกลมหายใจของเจ้า ข้าได้ยินหมด', 'ก้าวต่อไปของเจ้า ข้ารออยู่แล้ว'],
  'break-guard': ['หลบอยู่หลังเกราะไปทั้งคืนหรือ ข้าจะทุบมันให้แตก', 'เกราะบางเพียงนี้ กันเงาข้าไม่ได้หรอก', 'ตั้งรับอย่างเดียว ไม่มีวันชนะ'],
  'counter-stance': ['คอมโบสวยดี แต่ข้าอ่านจังหวะเจ้าออกแล้ว', 'ยิ่งเร็ว ยิ่งพลาด ลองอีกทีสิ', 'ข้าจะรับทุกท่า แล้วคืนให้สองเท่า'],
  'bait-and-punish': ['บุกไม่ยั้งเลยนะ ระวังกับดักของข้า', 'เจ้ารีบร้อนเกินไป ศิษย์ใหม่', 'เข้ามาอีกสิ ข้าเปิดช่องไว้ให้แล้ว'],
  'shadow-eclipse': ['ความมืดหนาขึ้นทุกขณะ เจ้ามองเห็นข้าไหม', 'เงาของเจ้าเริ่มเป็นของข้าแล้ว', 'แสงสุดท้ายกำลังดับลง'],
  'desperate-frenzy': ['ข้ายังไม่สิ้น จะลากเจ้าลงเงาไปด้วยกัน', 'เลือดเงาเดือดพล่าน มาสู้กันให้จบ', 'นี่คือพลังสุดท้ายของเงาแลง'],
};

const STRATEGY_CUE = {
  'steady-pressure': 'growl', 'break-guard': 'growl', 'counter-stance': 'hiss',
  'bait-and-punish': 'laugh', 'shadow-eclipse': 'whisper', 'desperate-frenzy': 'roar',
};

const BOSS_NAMES = ['ท้าวเงาแลง', 'เสือสมิงเงา', 'ควายธนูหิน', 'ตัวมอมเฝ้าประตู'];
const TITLE_PREFIX = ['จารึก', 'ยันต์รอย', 'ตราประทับ', 'บันทึกศึก'];
const TITLE_SUFFIX = ['แห่งรัตติกาล', 'ใต้แสงจันทร์', 'กลางพายุเงา', 'ริมลานศาล', 'แห่งลมหนาว', 'เหนือเปลวเทียน'];

function num(value, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

/** Normalize boss-director telemetry. hpPct accepts 0-1 or 0-100. Shadow accepts boolean or 0-100. */
export function normalizeTelemetry(body = {}) {
  const clampInt = (v) => Math.max(0, Math.min(9999, Math.round(num(v))));
  let hpPct = num(body.hpPct, 100);
  if (hpPct > 0 && hpPct <= 1 && !Number.isInteger(hpPct)) hpPct *= 100;
  let shadow = body.shadow;
  shadow = typeof shadow === 'boolean' ? (shadow ? 100 : 0) : num(shadow, 0);
  if (shadow > 0 && shadow <= 1 && !Number.isInteger(shadow)) shadow *= 100;
  return {
    path: Number.isInteger(body.path) ? body.path : 3,
    attackCount: clampInt(body.attackCount),
    shieldCount: clampInt(body.shieldCount),
    comboCount: clampInt(body.comboCount),
    shadow: Math.max(0, Math.min(100, Math.round(shadow))),
    hpPct: Math.max(0, Math.min(100, Math.round(hpPct))),
  };
}

/** Deterministic tactical director (no randomness: same telemetry → same answer). */
export function deterministicDirector(t) {
  let strategy = 'steady-pressure';
  if (t.hpPct <= 25) strategy = 'desperate-frenzy';
  else if (t.shadow >= 60) strategy = 'shadow-eclipse';
  else if (t.comboCount >= 5) strategy = 'counter-stance';
  else if (t.shieldCount >= 3 && t.shieldCount > t.attackCount * 1.5) strategy = 'break-guard';
  else if (t.attackCount >= 4 && t.attackCount > t.shieldCount * 2) strategy = 'bait-and-punish';
  const lines = TAUNTS[strategy];
  const tauntTh = lines[(t.attackCount + t.shieldCount + t.comboCount + t.path) % lines.length];
  const intensity = Math.min(1, Math.round(((100 - t.hpPct) / 100 + t.shadow / 200 + t.comboCount / 20) * 100) / 100);
  return { strategy, tauntTh, voiceCue: STRATEGY_CUE[strategy], intensity };
}

/** Deterministic trial lore from the on-chain seed. */
export function deterministicLore({ seed, pathNameTh, bossId, seals, durationMs }) {
  const b = Buffer.from(String(seed).replace(/^0x/, '').padEnd(64, '0'), 'hex');
  const boss = BOSS_NAMES[bossId % BOSS_NAMES.length];
  const titleTh = `${TITLE_PREFIX[b[6] % TITLE_PREFIX.length]}${pathNameTh}${TITLE_SUFFIX[b[7] % TITLE_SUFFIX.length]}`;
  const seconds = Math.max(1, Math.round(durationMs / 1000));
  const loreTh =
    `ผู้ฝึก${pathNameTh}ยืนหยัดต่อหน้า${boss} ประสานมุทรา ${seals} ท่าภายใน ${seconds} วินาที ` +
    `รอยเรขาจึงถูกจารลงบนแผ่นศิลาแห่งศาลเงา เป็นพยานว่าวิชานี้ได้มาด้วยความเพียรมิใช่โชคชะตา`;
  return { titleTh, loreTh };
}

function extractJson(text) {
  if (typeof text !== 'string') return null;
  const match = text.match(/\{[\s\S]*\}/);
  if (!match) return null;
  try {
    return JSON.parse(match[0]);
  } catch {
    return null;
  }
}

const SAFETY_SYSTEM_RULES =
  'Rules: write ONLY original content for SAIYAVET, an original Thai-folklore-inspired fantasy game. ' +
  'Never mention or allude to any existing anime, manga, novel, film or game franchise or its characters. ' +
  'Never reference real religions, real prayers, real chants, monks or sacred texts, and never mention any ethnicity or nationality. ' +
  'No gambling, money or token talk. Reply with a single JSON object and nothing else.';

export function createAiSponsors({ env = process.env, fetchImpl = globalThis.fetch } = {}) {
  const tencentKey = env.TENCENT_API_KEY || env.TENCENT_TOKENHUB_API_KEY || '';
  const tencentUrl = env.TENCENT_TOKENHUB_URL || TENCENT_DEFAULT_URL;
  const tencentModel = env.TENCENT_MODEL || 'hunyuan-turbos-latest';
  const tencentTimeoutMs = Math.max(500, Math.min(15_000, num(env.TENCENT_TIMEOUT_MS, 4500)));
  const elevenKey = env.ELEVENLABS_API_KEY || '';
  const elevenVoice = env.ELEVENLABS_VOICE_ID || 'JBFqnCBsd6RMkjVDRZzb';
  const elevenModel = env.ELEVENLABS_MODEL_ID || 'eleven_v3';
  const elevenTimeoutMs = Math.max(1000, Math.min(20_000, num(env.ELEVENLABS_TIMEOUT_MS, 8000)));

  async function tencentJson(userPrompt, maxTokens = 300) {
    const res = await fetchImpl(tencentUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${tencentKey}` },
      body: JSON.stringify({
        model: tencentModel,
        temperature: 0.6,
        max_tokens: maxTokens,
        messages: [
          { role: 'system', content: SAFETY_SYSTEM_RULES },
          { role: 'user', content: userPrompt },
        ],
      }),
      signal: AbortSignal.timeout(tencentTimeoutMs),
    });
    if (!res.ok) throw new Error(`Tencent TokenHub HTTP ${res.status}`);
    const json = await res.json();
    const parsed = extractJson(json?.choices?.[0]?.message?.content);
    if (!parsed) throw new Error('Tencent TokenHub returned no JSON');
    return parsed;
  }

  return {
    tencentConfigured: Boolean(tencentKey),
    elevenLabsConfigured: Boolean(elevenKey),

    async bossDirector(body = {}) {
      const t = normalizeTelemetry(body);
      const fallback = deterministicDirector(t);
      if (!tencentKey) return { ok: true, ...fallback, provider: 'fallback', telemetry: t };
      try {
        const out = await tencentJson(
          `You direct the boss "ท้าวเงาแลง" in a real-time duel. Player telemetry: ${JSON.stringify(t)} ` +
            `(hpPct = boss HP percent, shadow = darkness meter 0-100). ` +
            `Choose "strategy" from ${JSON.stringify(STRATEGIES)} and "voiceCue" from ${JSON.stringify(VOICE_CUES)}, ` +
            'and write "tauntTh": one short menacing Thai taunt of at most 60 characters. ' +
            'JSON shape: {"strategy":"...","tauntTh":"...","voiceCue":"..."}',
          200,
        );
        const strategy = STRATEGIES.includes(out.strategy) ? out.strategy : fallback.strategy;
        const voiceCue = VOICE_CUES.includes(out.voiceCue) ? out.voiceCue : STRATEGY_CUE[strategy];
        const taunt = filterAiText(out.tauntTh, TAUNTS[strategy][0], { maxLength: 120 });
        return {
          ok: true, strategy, tauntTh: taunt.text, voiceCue, intensity: fallback.intensity,
          provider: 'tencent', safetyFiltered: taunt.blocked, telemetry: t,
        };
      } catch (err) {
        return { ok: true, ...fallback, provider: 'fallback', fallbackReason: String(err.message).slice(0, 120), telemetry: t };
      }
    },

    async trialLore(input) {
      const fallback = deterministicLore(input);
      if (!tencentKey) return { ...fallback, provider: 'fallback', blocked: false };
      try {
        const out = await tencentJson(
          `Write an inscription for a finished trial. Path: ${input.pathNameTh}. Boss: ${BOSS_NAMES[input.bossId % BOSS_NAMES.length]}. ` +
            `Hand seals performed: ${input.seals}. Duration: ${Math.round(input.durationMs / 1000)} seconds. ` +
            'Return {"titleTh": "<Thai title, max 40 chars>", "loreTh": "<2 short Thai sentences, max 220 chars, original lore>"}',
          320,
        );
        const title = filterAiText(out.titleTh, fallback.titleTh, { maxLength: 80 });
        const lore = filterAiText(out.loreTh, fallback.loreTh, { maxLength: 400 });
        return { titleTh: title.text, loreTh: lore.text, provider: 'tencent', blocked: title.blocked || lore.blocked };
      } catch {
        return { ...fallback, provider: 'fallback', blocked: false };
      }
    },

    async tts(body = {}) {
      const text = typeof body.text === 'string' ? body.text.trim().slice(0, 300) : '';
      if (!text) return { ok: false, fallback: true, reason: 'EMPTY_TEXT' };
      const verdict = checkText(text);
      if (!verdict.safe) {
        return { ok: false, fallback: true, reason: 'SAFETY_BLOCKED', categories: [...new Set(verdict.hits.map((h) => h.category))] };
      }
      if (!elevenKey) return { ok: false, fallback: true, reason: 'ELEVENLABS_NOT_CONFIGURED' };
      const voiceId = /^[A-Za-z0-9]{10,40}$/.test(String(body.voiceId ?? '')) ? body.voiceId : elevenVoice;
      try {
        const res = await fetchImpl(`${ELEVENLABS_DEFAULT_URL}/${voiceId}?output_format=mp3_44100_128`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', accept: 'audio/mpeg', 'xi-api-key': elevenKey },
          body: JSON.stringify({ text, model_id: elevenModel }),
          signal: AbortSignal.timeout(elevenTimeoutMs),
        });
        if (!res.ok) return { ok: false, fallback: true, reason: `ELEVENLABS_HTTP_${res.status}` };
        const audio = Buffer.from(await res.arrayBuffer());
        return { ok: true, provider: 'elevenlabs', mimeType: 'audio/mpeg', audioBase64: audio.toString('base64'), bytes: audio.length };
      } catch (err) {
        return { ok: false, fallback: true, reason: err.name === 'TimeoutError' ? 'ELEVENLABS_TIMEOUT' : 'ELEVENLABS_ERROR' };
      }
    },
  };
}
