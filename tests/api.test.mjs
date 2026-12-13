// ไสยเวทย์ (SAIYAVET) — API + compliance tests.   Run: node --test tests/api.test.mjs
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, mkdirSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer, createApp, resolveStaticPath, DEFAULT_PUBLIC_DIR } from '../server/index.mjs';
import {
  computeSeed, keccakHex, mintDigest, onChainRunId, privateKeyToAddress, recoverAddress, renderYantraSVG,
  signDigest, toChecksumAddress, trialDigest, RELIC_CATALOG, ZERO_ADDRESS, utf8Bytes,
} from '../server/saiyavet-service.mjs';
import { checkText, filterAiText, checkValue } from '../server/safety-filter.mjs';
import { deterministicDirector, deterministicLore, normalizeTelemetry, STRATEGIES, VOICE_CUES } from '../server/ai-sponsors.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const DEFAULT_WALLET = '0xF9aeDa8DD4E7ff4F1Ef1312920050DC2f50Ee387';
const WALLET_B = '0x1111111111111111111111111111111111111111';
const HEX32 = /^0x[0-9a-f]{64}$/;

/** Boot an isolated server on an ephemeral port. */
async function boot(options = {}) {
  const server = createServer({ env: {}, ...options });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const api = async (path, body, method = body === undefined ? 'GET' : 'POST') => {
    const res = await fetch(base + path, {
      method,
      headers: body === undefined ? {} : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
    });
    const text = await res.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {}
    return { status: res.status, json, text, headers: res.headers };
  };
  const close = () =>
    new Promise((r) => {
      server.close(r);
      server.closeAllConnections();
    });
  return { server, base, api, close };
}

function mockTencent(content, calls = []) {
  return async (url, init) => {
    calls.push({ url, init });
    if (content instanceof Error) throw content;
    return new Response(JSON.stringify({ choices: [{ message: { role: 'assistant', content } }] }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  };
}

// ───────────────────────────── config ─────────────────────────────
describe('GET /api/saiyavet/config', () => {
  test('returns KUB testnet chain config in local-sim mode with sponsor flags', async () => {
    const app = await boot();
    try {
      const { status, json } = await app.api('/api/saiyavet/config');
      assert.equal(status, 200);
      assert.equal(json.ok, true);
      assert.equal(json.chainId, 25925);
      assert.equal(json.rpcUrl, 'https://rpc-testnet.bitkubchain.io');
      assert.equal(json.explorerUrl, 'https://testnet.kubscan.com');
      assert.equal(json.mode, 'local-sim');
      assert.equal(json.contractAddress, null);
      assert.deepEqual(json.sponsors, { kubChain: true, tencentConfigured: false, elevenLabsConfigured: false });
      assert.equal(json.economy.kubCostToPlayer, '0');
      assert.equal(json.economy.payments, false);
      assert.equal(json.economy.randomRewards, false);
      assert.equal(json.defaultPlayerWallet, DEFAULT_WALLET);
    } finally {
      await app.close();
    }
  });

  test('reports sponsors configured from env; testnet mode needs contract + relayer key', async () => {
    const key = `0x${'22'.repeat(32)}`;
    const app = await boot({
      env: {
        TENCENT_API_KEY: 'x', ELEVENLABS_API_KEY: 'y',
        SAIYAVET_CONTRACT_ADDRESS: '0x5fbdb2315678afecb367f032d93f642f64180aa3', RELAYER_PRIVATE_KEY: key,
      },
    });
    try {
      const { json } = await app.api('/api/saiyavet/config');
      assert.equal(json.sponsors.tencentConfigured, true);
      assert.equal(json.sponsors.elevenLabsConfigured, true);
      assert.equal(json.mode, 'testnet');
      assert.equal(json.contractAddress, '0x5FbDB2315678afecb367f032d93F642f64180aa3');
      assert.equal(json.relayer, privateKeyToAddress(key));
    } finally {
      await app.close();
    }
  });
});

// ───────────────────────────── relics + minting ─────────────────────────────
describe('relics + mint-relic (Taba-only, soulbound, replay-protected)', () => {
  let app;
  let config;
  before(async () => {
    app = await boot();
    config = (await app.api('/api/saiyavet/config')).json;
  });
  after(() => app.close());

  test('GET relics: starter Taba ≥ 160 and the deterministic 4-relic catalog', async () => {
    const { status, json } = await app.api(`/api/saiyavet/relics?wallet=${DEFAULT_WALLET}`);
    assert.equal(status, 200);
    assert.equal(json.ok, true);
    assert.equal(json.wallet, DEFAULT_WALLET);
    assert.ok(json.tabaBalance >= 160, `starter balance ${json.tabaBalance}`);
    assert.deepEqual(json.ownedRelics, []);
    assert.deepEqual(json.relicsCatalog.map((r) => r.id), ['meed-mor', 'takrud', 'luk-sakod', 'khiao-suea']);
    const byId = Object.fromEntries(json.relicsCatalog.map((r) => [r.id, r.stats]));
    assert.equal(byId['meed-mor'].dmgBps, 2500);
    assert.equal(byId['meed-mor'].critBps, 1500);
    assert.equal(byId.takrud.defBps, 3000);
    assert.equal(byId.takrud.mpBonus, 25);
    assert.equal(byId.takrud.shadowReductionBps, 3000);
    assert.equal(byId['luk-sakod'].voiceThresholdDeltaBps, -1000);
    assert.equal(byId['luk-sakod'].mudraThresholdDeltaBps, -800);
    assert.equal(byId['khiao-suea'].atkBps, 2000);
    assert.equal(byId['khiao-suea'].critBps, 2000);
    assert.equal(byId['khiao-suea'].summonBps, 3000);
    for (const r of json.relicsCatalog) {
      assert.equal(r.kubCost, '0');
      assert.ok(r.tabaCost <= json.tabaBalance, `${r.id} is affordable from the starter balance`);
    }
  });

  test('GET relics without wallet uses the default player wallet; bad wallet → 400', async () => {
    assert.equal((await app.api('/api/saiyavet/relics')).json.wallet, DEFAULT_WALLET);
    const bad = await app.api('/api/saiyavet/relics?wallet=0x123');
    assert.equal(bad.status, 400);
    assert.equal(bad.json.error, 'INVALID_WALLET');
  });

  test('mint with sufficient Taba returns token, tx hash, stats and a valid EIP-712 attestation', async () => {
    const before = (await app.api(`/api/saiyavet/relics?wallet=${DEFAULT_WALLET}`)).json.tabaBalance;
    const { status, json } = await app.api('/api/saiyavet/mint-relic', {
      wallet: DEFAULT_WALLET, relicId: 'khiao-suea', tabaSpent: 180, runId: 'run-forge-001',
    });
    assert.equal(status, 200, JSON.stringify(json));
    assert.equal(json.ok, true);
    assert.equal(json.tokenId, 1);
    assert.equal(json.relicId, 'khiao-suea');
    assert.equal(json.tabaBalance, before - 180);
    assert.equal(json.kubCost, '0');
    assert.equal(json.gasSponsored, true);
    assert.match(json.txHash, HEX32);
    assert.ok(json.explorerUrl.startsWith('https://testnet.kubscan.com/'));
    assert.equal(json.ownedRelics.length, 1);
    assert.equal(json.ownedRelics[0].soulbound, true);
    assert.equal(json.onChainStats.summonBps, 3000);
    assert.equal(json.onChainStats.atkBps, 2000);
    assert.match(json.attestationSignature, /^0x[0-9a-f]{130}$/);

    // The attestation must be exactly what SaiyavetRelics.mintRelicWithAttestation verifies.
    const domain = { chainId: 25925, verifyingContract: ZERO_ADDRESS };
    const runId32 = onChainRunId('mint', 'run-forge-001');
    const digest = mintDigest(domain, { player: DEFAULT_WALLET, relicType: 3, runId: runId32, deadline: json.attestation.message.deadline });
    assert.equal(json.attestation.digest, `0x${Buffer.from(digest).toString('hex')}`);
    assert.equal(recoverAddress(digest, json.attestationSignature), config.attestor);

    const after = (await app.api(`/api/saiyavet/relics?wallet=${DEFAULT_WALLET}`)).json;
    assert.equal(after.tabaBalance, before - 180);
    assert.equal(after.ownedRelics[0].relicId, 'khiao-suea');
    assert.equal(after.relicsCatalog.find((r) => r.id === 'khiao-suea').owned, true);
  });

  test('mint with insufficient Taba → 422 INSUFFICIENT_TABA and nothing is spent', async () => {
    const before = (await app.api(`/api/saiyavet/relics?wallet=${DEFAULT_WALLET}`)).json;
    assert.ok(before.tabaBalance < 120);
    const { status, json } = await app.api('/api/saiyavet/mint-relic', {
      wallet: DEFAULT_WALLET, relicId: 'meed-mor', tabaSpent: 120, runId: 'run-forge-002',
    });
    assert.equal(status, 422);
    assert.equal(json.ok, false);
    assert.equal(json.error, 'INSUFFICIENT_TABA');
    const after = (await app.api(`/api/saiyavet/relics?wallet=${DEFAULT_WALLET}`)).json;
    assert.equal(after.tabaBalance, before.tabaBalance);
    assert.equal(after.ownedRelics.length, 1);
  });

  test('replayed runId → 409 RUN_ALREADY_CONSUMED (even for another wallet/relic)', async () => {
    const replay = await app.api('/api/saiyavet/mint-relic', {
      wallet: WALLET_B, relicId: 'luk-sakod', tabaSpent: 150, runId: 'run-forge-001',
    });
    assert.equal(replay.status, 409);
    assert.equal(replay.json.error, 'RUN_ALREADY_CONSUMED');
    assert.equal((await app.api(`/api/saiyavet/relics?wallet=${WALLET_B}`)).json.ownedRelics.length, 0);
  });

  test('a failed (insufficient) attempt does not burn its runId', async () => {
    const ok = await app.api('/api/saiyavet/mint-relic', { wallet: WALLET_B, relicId: 'meed-mor', runId: 'run-forge-002' });
    assert.equal(ok.status, 200, JSON.stringify(ok.json));
    assert.equal(ok.json.tokenId, 2);
  });

  test('rejects any payment field (0 KUB rule), wrong Taba price, duplicates and unknown relics', async () => {
    for (const field of ['value', 'price', 'kub', 'usdt', 'thb', 'paymentAmount']) {
      const res = await app.api('/api/saiyavet/mint-relic', {
        wallet: WALLET_B, relicId: 'takrud', tabaSpent: 100, runId: `pay-${field}`, [field]: '1000000000000000000',
      });
      assert.equal(res.status, 400, field);
      assert.equal(res.json.error, 'PAYMENT_NOT_ALLOWED', field);
    }
    const mismatch = await app.api('/api/saiyavet/mint-relic', { wallet: WALLET_B, relicId: 'takrud', tabaSpent: 1, runId: 'cheap' });
    assert.equal(mismatch.status, 400);
    assert.equal(mismatch.json.error, 'TABA_MISMATCH');
    const dup = await app.api('/api/saiyavet/mint-relic', { wallet: WALLET_B, relicId: 'meed-mor', tabaSpent: 120, runId: 'dup' });
    assert.equal(dup.status, 409);
    assert.equal(dup.json.error, 'RELIC_ALREADY_OWNED');
    const unknown = await app.api('/api/saiyavet/mint-relic', { wallet: WALLET_B, relicId: 'mystery-box', runId: 'u1' });
    assert.equal(unknown.status, 400);
    assert.equal(unknown.json.error, 'UNKNOWN_RELIC');
    const noRun = await app.api('/api/saiyavet/mint-relic', { wallet: WALLET_B, relicId: 'takrud' });
    assert.equal(noRun.status, 400);
    assert.equal(noRun.json.error, 'INVALID_RUN_ID');
  });

  test('accepts the frontend runId format (<uuid>:<relicId>)', async () => {
    const res = await app.api('/api/saiyavet/mint-relic', {
      wallet: '0x3333333333333333333333333333333333333333', relicId: 'takrud', tabaSpent: 100,
      runId: '0b6f1f0e-8c1a-4c4e-9a52-6f1f2b9d1c3e:takrud',
    });
    assert.equal(res.status, 200, JSON.stringify(res.json));
  });

  test('concurrent mints cannot double-spend Taba', async () => {
    const wallet = '0x2222222222222222222222222222222222222222';
    const results = await Promise.all(
      ['khiao-suea', 'takrud', 'meed-mor'].map((relicId, i) => app.api('/api/saiyavet/mint-relic', { wallet, relicId, runId: `race-${i}` })),
    );
    const ok = results.filter((r) => r.status === 200).length;
    const balance = (await app.api(`/api/saiyavet/relics?wallet=${wallet}`)).json.tabaBalance;
    assert.ok(balance >= 0);
    assert.equal(ok, 1);
  });
});

// ───────────────────────────── inscribe ─────────────────────────────
describe('POST /api/saiyavet/inscribe', () => {
  const body = {
    wallet: DEFAULT_WALLET, path: 2, bossId: 1, sealMask: 0b1011, chantHash: `0x${'ab'.repeat(32)}`, durationMs: 42000, runId: 'trial-77',
  };

  test('returns deterministic seed, Thai lore, yantra params, tx hash, attestation, and earned Taba', async () => {
    const app = await boot();
    try {
      const before = (await app.api('/api/saiyavet/relics')).json.tabaBalance;
      const { status, json } = await app.api('/api/saiyavet/inscribe', body);
      assert.equal(status, 200, JSON.stringify(json));
      assert.equal(json.ok, true);
      assert.equal(json.inscriptionId, 1);
      assert.match(json.seed, HEX32);
      assert.match(json.txHash, HEX32);
      assert.ok(json.explorerUrl.startsWith('https://testnet.kubscan.com/'));
      assert.equal(typeof json.titleTh, 'string');
      assert.ok(json.titleTh.length > 3);
      assert.ok(json.loreTh.length > 10);
      assert.equal(json.loreProvider, 'fallback');
      assert.ok(checkText(json.titleTh + json.loreTh).safe);
      assert.equal(json.yantraParams.path, 2);
      assert.ok([4, 6, 8, 12].includes(json.yantraParams.petals));
      assert.ok(json.yantraParams.svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"'));
      assert.equal(json.yantraParams.svg, renderYantraSVG(json.seed, 2));
      assert.ok(json.tabaEarned > 0);
      assert.equal(json.tabaBalance, before + json.tabaEarned);

      // Seed is exactly SaiyavetRelics.computeSeed(...) for this chain + contract.
      const domain = { chainId: 25925, verifyingContract: ZERO_ADDRESS };
      const trial = { ...json.attestation.message };
      assert.equal(trial.runId, onChainRunId('inscribe', 'trial-77'));
      assert.equal(json.seed, computeSeed(domain, trial));
      const digest = trialDigest(domain, trial);
      assert.equal(recoverAddress(digest, json.attestationSignature), json.attestation.signer);

      const replay = await app.api('/api/saiyavet/inscribe', body);
      assert.equal(replay.status, 409);
      assert.equal(replay.json.error, 'RUN_ALREADY_CONSUMED');

      const svg = await app.api(`/api/saiyavet/yantra.svg?seed=${json.seed}&path=2`);
      assert.equal(svg.status, 200);
      assert.match(svg.headers.get('content-type'), /image\/svg\+xml/);
      assert.equal(svg.text, json.yantraParams.svg);
    } finally {
      await app.close();
    }
  });

  test('same inputs on a fresh server → same seed and same fallback lore (no randomness)', async () => {
    const [a, b] = [await boot(), await boot()];
    try {
      const ra = (await a.api('/api/saiyavet/inscribe', body)).json;
      const rb = (await b.api('/api/saiyavet/inscribe', body)).json;
      assert.equal(ra.seed, rb.seed);
      assert.equal(ra.titleTh, rb.titleTh);
      assert.equal(ra.tabaEarned, rb.tabaEarned);
    } finally {
      await Promise.all([a.close(), b.close()]);
    }
  });

  test('accepts path names and plain-text chants; plain text is hashed', async () => {
    const app = await boot();
    try {
      const { status, json } = await app.api('/api/saiyavet/inscribe', { ...body, path: 'dark', chantHash: 'ลมหายใจแห่งศิลา', runId: 't-2' });
      assert.equal(status, 200, JSON.stringify(json));
      assert.equal(json.path, 1);
      assert.equal(json.pathId, 'dark');
      for (const [i, [alias, index]] of [['white', 0], ['hybrid', 2], ['mudra', 1], ['balanced', 3]].entries()) {
        const r = await app.api('/api/saiyavet/inscribe', { ...body, path: alias, runId: `alias-${i}` });
        assert.equal(r.json.path, index, alias);
      }
      assert.equal(json.attestation.message.chantHash, keccakHex(utf8Bytes('ลมหายใจแห่งศิลา')));
      const bad = await app.api('/api/saiyavet/inscribe', { ...body, path: 9, runId: 't-3' });
      assert.equal(bad.status, 400);
      assert.equal(bad.json.error, 'INVALID_PATH');
    } finally {
      await app.close();
    }
  });

  test('blocks chant text with third-party IP or banned cultural/religious terms', async () => {
    const app = await boot();
    try {
      for (const [i, chant] of ['Rasengan of Naruto', 'expecto patronum hogwarts', 'คาถาพุทธคุณ', 'ยันต์อักษรเขมร'].entries()) {
        const res = await app.api('/api/saiyavet/inscribe', { ...body, chantHash: chant, runId: `blocked-${i}` });
        assert.equal(res.status, 422, chant);
        assert.equal(res.json.error, 'SAFETY_BLOCKED', chant);
      }
      // A blocked request must not consume the runId.
      assert.equal((await app.api('/api/saiyavet/inscribe', { ...body, runId: 'blocked-0' })).status, 200);
    } finally {
      await app.close();
    }
  });

  test('Tencent lore is used when safe, and replaced by the deterministic fallback when it leaks banned terms', async () => {
    const safe = await boot({ env: { TENCENT_API_KEY: 'k' }, fetchImpl: mockTencent('{"titleTh":"ศิลาจารึกเงาจันทร์","loreTh":"ผู้ฝึกยืนหยัดกลางลมหนาว"}') });
    const leaky = await boot({
      env: { TENCENT_API_KEY: 'k' },
      fetchImpl: mockTencent('{"titleTh":"บทพุทธคุณแห่งนารูโตะ","loreTh":"Harry Potter met the Hokage in Hogwarts"}'),
    });
    try {
      const a = (await safe.api('/api/saiyavet/inscribe', body)).json;
      assert.equal(a.loreProvider, 'tencent');
      assert.equal(a.titleTh, 'ศิลาจารึกเงาจันทร์');
      assert.equal(a.safetyFiltered, false);
      const b = (await leaky.api('/api/saiyavet/inscribe', body)).json;
      assert.equal(b.ok, true);
      assert.equal(b.safetyFiltered, true);
      assert.ok(checkText(b.titleTh).safe && checkText(b.loreTh).safe);
      assert.equal(b.titleTh, deterministicLore({ seed: b.seed, pathNameTh: 'สายผสม', bossId: 1, seals: 3, durationMs: 42000 }).titleTh);
    } finally {
      await Promise.all([safe.close(), leaky.close()]);
    }
  });
});

// ───────────────────────────── boss director ─────────────────────────────
describe('POST /api/saiyavet/boss-director', () => {
  test('deterministic fallback picks tactics from telemetry', async () => {
    const app = await boot();
    try {
      const low = await app.api('/api/saiyavet/boss-director', { path: 0, attackCount: 3, shieldCount: 1, comboCount: 2, shadow: 10, hpPct: 20 });
      assert.equal(low.status, 200);
      assert.equal(low.json.ok, true);
      assert.equal(low.json.provider, 'fallback');
      assert.equal(low.json.strategy, 'desperate-frenzy');
      assert.equal(low.json.voiceCue, 'roar');
      assert.ok(low.json.tauntTh.length > 0);
      assert.ok(checkText(low.json.tauntTh).safe);

      const turtle = await app.api('/api/saiyavet/boss-director', { path: 'mudra', attackCount: 1, shieldCount: 6, comboCount: 0, shadow: 0, hpPct: 80 });
      assert.equal(turtle.json.strategy, 'break-guard');
      const dark = await app.api('/api/saiyavet/boss-director', { attackCount: 1, shieldCount: 1, comboCount: 0, shadow: 0.75, hpPct: 0.9 });
      assert.equal(dark.json.strategy, 'shadow-eclipse');
      const again = await app.api('/api/saiyavet/boss-director', { path: 0, attackCount: 3, shieldCount: 1, comboCount: 2, shadow: 10, hpPct: 20 });
      assert.deepEqual(again.json, low.json);
    } finally {
      await app.close();
    }
  });

  test('calls Tencent TokenHub when configured, and filters unsafe taunts', async () => {
    const calls = [];
    const good = await boot({
      env: { TENCENT_API_KEY: 'secret-key' },
      fetchImpl: mockTencent('```json\n{"strategy":"counter-stance","tauntTh":"จังหวะเจ้าช้าไปหนึ่งก้าว","voiceCue":"hiss"}\n```', calls),
    });
    const bad = await boot({
      env: { TENCENT_API_KEY: 'secret-key' },
      fetchImpl: mockTencent('{"strategy":"nuke","tauntTh":"Believe it! Naruto Uzumaki ชนะ","voiceCue":"sing"}'),
    });
    const down = await boot({ env: { TENCENT_API_KEY: 'secret-key' }, fetchImpl: mockTencent(new Error('network down')) });
    try {
      const telemetry = { path: 1, attackCount: 2, shieldCount: 2, comboCount: 6, shadow: 0, hpPct: 70 };
      const a = (await good.api('/api/saiyavet/boss-director', telemetry)).json;
      assert.equal(a.provider, 'tencent');
      assert.equal(a.strategy, 'counter-stance');
      assert.equal(a.tauntTh, 'จังหวะเจ้าช้าไปหนึ่งก้าว');
      assert.equal(a.voiceCue, 'hiss');
      assert.equal(calls[0].url, 'https://tokenhub-intl.tencentcloudmaas.com/v1/chat/completions');
      assert.equal(calls[0].init.headers.authorization, 'Bearer secret-key');
      assert.ok(calls[0].init.signal, 'request carries a timeout signal');

      const b = (await bad.api('/api/saiyavet/boss-director', telemetry)).json;
      assert.equal(b.provider, 'tencent');
      assert.ok(STRATEGIES.includes(b.strategy));
      assert.ok(VOICE_CUES.includes(b.voiceCue));
      assert.equal(b.safetyFiltered, true);
      assert.ok(checkText(b.tauntTh).safe);
      assert.ok(!/naruto/i.test(b.tauntTh));

      const c = (await down.api('/api/saiyavet/boss-director', telemetry)).json;
      assert.equal(c.ok, true);
      assert.equal(c.provider, 'fallback');
      assert.equal(c.strategy, 'counter-stance');
    } finally {
      await Promise.all([good.close(), bad.close(), down.close()]);
    }
  });
});

// ───────────────────────────── TTS ─────────────────────────────
describe('POST /api/saiyavet/tts', () => {
  test('graceful fallback without ElevenLabs key', async () => {
    const app = await boot();
    try {
      const { status, json } = await app.api('/api/saiyavet/tts', { text: 'เงาแลงตื่นแล้ว' });
      assert.equal(status, 200);
      assert.equal(json.ok, false);
      assert.equal(json.fallback, true);
    } finally {
      await app.close();
    }
  });

  test('proxies ElevenLabs when configured and refuses unsafe text', async () => {
    const calls = [];
    const fetchImpl = async (url, init) => {
      calls.push({ url, init });
      return new Response(new Uint8Array([0x49, 0x44, 0x33, 1, 2, 3]), { status: 200, headers: { 'content-type': 'audio/mpeg' } });
    };
    const app = await boot({ env: { ELEVENLABS_API_KEY: 'el-key' }, fetchImpl });
    try {
      const ok = (await app.api('/api/saiyavet/tts', { text: 'เงาแลงตื่นแล้ว' })).json;
      assert.equal(ok.ok, true);
      assert.equal(ok.provider, 'elevenlabs');
      assert.equal(Buffer.from(ok.audioBase64, 'base64').subarray(0, 3).toString(), 'ID3');
      assert.ok(calls[0].url.startsWith('https://api.elevenlabs.io/v1/text-to-speech/'));
      assert.equal(calls[0].init.headers['xi-api-key'], 'el-key');
      const blocked = (await app.api('/api/saiyavet/tts', { text: 'Hogwarts calling' })).json;
      assert.equal(blocked.ok, false);
      assert.equal(blocked.reason, 'SAFETY_BLOCKED');
      assert.equal(calls.length, 1, 'unsafe text never reaches ElevenLabs');
    } finally {
      await app.close();
    }
  });
});

// ───────────────────────────── safety filter ─────────────────────────────
describe('safety-filter.mjs', () => {
  test('blocks ninja-anime IP, wizard-novel IP, ethnic and religious-chant terms (incl. obfuscation)', () => {
    const blocked = [
      'Naruto', 'N4RUT0 run', 'u.z.u.m.a.k.i', 'Sharingan eyes', 'Hokage tower', 'kage bunshin no jutsu',
      'Harry Potter', 'hogwarts', 'Avada Kedavra', 'Voldemort', 'expecto patronum',
      'นารูโตะ', 'ซาสึเกะ', 'แฮร์รี่ พอตเตอร์', 'ฮอกวอตส์',
      'อักษรเขมร', 'เขมร', 'khmer script', 'พุทธคุณ', 'อิติปิโส ภะคะวา', 'นะโม ตัสสะ', 'คาถาชินบัญชร',
    ];
    for (const text of blocked) assert.equal(checkText(text).safe, false, `should block: ${text}`);
    assert.equal(checkText('อักษรเขมร').hits[0].category, 'cultural-ethnic');
    assert.equal(checkText('พุทธคุณ').hits[0].category, 'religious-chant');
    assert.equal(checkText('Naruto').hits[0].category, 'ip-ninja-anime');
    assert.equal(checkText('Hogwarts').hits[0].category, 'ip-wizard-novel');
  });

  test('allows original SAIYAVET content (relics, boss lines, lore)', () => {
    for (const relic of RELIC_CATALOG) assert.ok(checkValue(relic).safe, relic.id);
    for (let hp = 0; hp <= 100; hp += 10) {
      for (let s = 0; s <= 8; s += 2) {
        const d = deterministicDirector(normalizeTelemetry({ hpPct: hp, shieldCount: s, attackCount: 8 - s, comboCount: s, shadow: hp % 70 }));
        assert.ok(checkText(d.tauntTh).safe, d.tauntTh);
      }
    }
    for (let i = 0; i < 20; i++) {
      const lore = deterministicLore({ seed: keccakHex(`seed-${i}`), pathNameTh: 'สายขาว', bossId: i, seals: 3, durationMs: 30000 });
      assert.ok(checkText(lore.titleTh + lore.loreTh).safe);
    }
    for (const ok of ['ขอมอบพลังให้ผู้กล้า', 'ตะกรุดกันเงา', 'chakra', 'ninja-free original game']) assert.ok(checkText(ok).safe, ok);
  });

  test('filterAiText swaps unsafe or empty AI output for the fallback', () => {
    assert.deepEqual(filterAiText('ลมเงาโหมกระหน่ำ', 'fb'), { text: 'ลมเงาโหมกระหน่ำ', blocked: false, hits: [] });
    const r = filterAiText('Dumbledore says hi', 'คำสาปเงียบงัน');
    assert.equal(r.text, 'คำสาปเงียบงัน');
    assert.equal(r.blocked, true);
    assert.equal(filterAiText('', 'fb').text, 'fb');
  });
});

// ───────────────────────────── static + routing ─────────────────────────────
describe('static file server', () => {
  let dir;
  let app;
  before(async () => {
    dir = mkdtempSync(join(tmpdir(), 'saiyavet-public-'));
    mkdirSync(join(dir, 'engine'));
    mkdirSync(join(dir, 'models'));
    writeFileSync(join(dir, 'index.html'), '<!doctype html><title>SAIYAVET</title>');
    writeFileSync(join(dir, 'app.js'), 'export const x = 1;');
    writeFileSync(join(dir, 'engine', 'core.mjs'), 'export default 1;');
    writeFileSync(join(dir, 'style.css'), 'body{}');
    writeFileSync(join(dir, 'icon.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>');
    writeFileSync(join(dir, 'pic.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47]));
    writeFileSync(join(dir, 'vision.wasm'), Buffer.from([0, 0x61, 0x73, 0x6d]));
    writeFileSync(join(dir, 'models', 'hand.task'), Buffer.from([1, 2, 3]));
    writeFileSync(join(dir, '.env'), 'SECRET=1');
    writeFileSync(join(tmpdir(), 'saiyavet-outside.txt'), 'outside');
    app = await boot({ publicDir: dir });
  });
  after(async () => {
    await app.close();
    rmSync(dir, { recursive: true, force: true });
  });

  test('serves index.html at / and correct MIME types', async () => {
    const root = await app.api('/');
    assert.equal(root.status, 200);
    assert.match(root.headers.get('content-type'), /^text\/html/);
    assert.match(root.text, /SAIYAVET/);
    const expected = {
      '/app.js': /^text\/javascript/,
      '/engine/core.mjs': /^text\/javascript/,
      '/style.css': /^text\/css/,
      '/icon.svg': /^image\/svg\+xml/,
      '/pic.png': /^image\/png/,
      '/vision.wasm': /^application\/wasm/,
      '/models/hand.task': /^application\/octet-stream/,
    };
    for (const [path, mime] of Object.entries(expected)) {
      const res = await app.api(path);
      assert.equal(res.status, 200, path);
      assert.match(res.headers.get('content-type'), mime, path);
      assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    }
    assert.equal((await app.api('/missing.js')).status, 404);
  });

  test('blocks path traversal and dotfiles', async () => {
    for (const evil of ['/../saiyavet-outside.txt', '/%2e%2e/saiyavet-outside.txt', '/..%2fsaiyavet-outside.txt', '/%5c..%5csaiyavet-outside.txt', '/.env', '/engine/%2e%2e/%2e%2e/saiyavet-outside.txt', '/C:/Windows/win.ini']) {
      const res = await app.api(evil);
      assert.ok([403, 404].includes(res.status), `${evil} → ${res.status}`);
      assert.ok(!res.text.includes('outside') && !res.text.includes('SECRET'), evil);
    }
    assert.equal(resolveStaticPath(resolve(dir), '/a/../../x'), null);
    assert.equal(resolveStaticPath(resolve(dir), '/%00'), null);
  });

  test('serves the real public/game assets', async () => {
    const real = await boot();
    try {
      const art = join(DEFAULT_PUBLIC_DIR, 'assets', 'art', 'relic-takrud.png');
      if (existsSync(art)) {
        const res = await fetch(`${real.base}/assets/art/relic-takrud.png`);
        assert.equal(res.status, 200);
        assert.equal(res.headers.get('content-type'), 'image/png');
        const png = Buffer.from(await res.arrayBuffer());
        assert.equal(png.subarray(1, 4).toString(), 'PNG');
      }
      if (existsSync(join(DEFAULT_PUBLIC_DIR, 'models', 'hand_landmarker.task'))) {
        const res = await fetch(`${real.base}/models/hand_landmarker.task`, { method: 'HEAD' });
        assert.equal(res.status, 200);
        assert.equal(res.headers.get('content-type'), 'application/octet-stream');
      }
    } finally {
      await real.close();
    }
  });

  test('API routing errors: 404 unknown route, 405 wrong method, 400 bad JSON', async () => {
    assert.equal((await app.api('/api/saiyavet/nope')).status, 404);
    const wrong = await app.api('/api/saiyavet/mint-relic');
    assert.equal(wrong.status, 405);
    const badJson = await app.api('/api/saiyavet/mint-relic', '{not json');
    assert.equal(badJson.status, 400);
    assert.equal(badJson.json.error, 'INVALID_JSON');
    const health = await app.api('/api/saiyavet/health');
    assert.equal(health.json.ok, true);
  });

  test('createApp exposes a plain (req,res) handler', () => {
    const handler = createApp({ env: {}, publicDir: dir });
    assert.equal(typeof handler, 'function');
    assert.equal(handler.length, 2);
    assert.equal(handler.service.getConfig().chainId, 25925);
  });
});

// ───────────────────────────── crypto + contract compliance ─────────────────────────────
describe('zero-dependency EVM toolkit + contract compliance', () => {
  test('keccak256, EIP-55 and ECDSA sign/recover', () => {
    assert.equal(keccakHex(new Uint8Array()), '0xc5d2460186f7233c927e7db2dcc703c0e500b653ca82273b7bfad8045d85a470');
    assert.equal(keccakHex(utf8Bytes('Transfer(address,address,uint256)')), '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef');
    assert.equal(toChecksumAddress(DEFAULT_WALLET.toLowerCase()), DEFAULT_WALLET);
    // Anvil / Hardhat account #0
    const pk = '0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80';
    assert.equal(privateKeyToAddress(pk), '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266');
    const digest = keccakHex(utf8Bytes('saiyavet'));
    const sig = signDigest(digest, pk);
    assert.ok(sig.s <= 0x7fffffffffffffffffffffffffffffff5d576e7357a4501ddfe92f46681b20a0n, 'low-s');
    assert.equal(recoverAddress(digest, sig.signature), '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266');
  });

  test('SaiyavetRelics.sol: no payable, soulbound, deterministic stats, required functions', () => {
    const src = readFileSync(resolve(HERE, '../contracts/SaiyavetRelics.sol'), 'utf8');
    const code = src.replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
    assert.equal(/\bpayable\b/.test(code), false, 'no payable functions');
    assert.equal(/prevrandao|blockhash|block\.difficulty/.test(code), false, 'no on-chain randomness');
    assert.match(code, /pragma solidity \^0\.8\.24;/);
    assert.match(code, /function mintRelicWithAttestation\(\s*address player,\s*uint8 relicType,\s*bytes32 runId,\s*uint64 deadline,\s*bytes calldata sig\s*\)/);
    assert.match(code, /function inscribeTrial\(\s*address player,\s*uint8 path,\s*uint8 bossId,\s*uint16 sealMask,\s*bytes32 chantHash,\s*uint32 durationMs,\s*bytes32 runId,\s*uint64 deadline,\s*bytes calldata sig\s*\)/);
    assert.match(code, /function getPlayerRelicStats\(address player\) external view/);
    assert.match(code, /function renderYantraSVG\(bytes32 seed, uint8 path\) public pure returns \(string memory\)/);
    assert.match(code, /function locked\(uint256\) external pure returns \(bool\)/);
    assert.match(code, /mapping\(bytes32 => bool\) public consumedRun/);
    assert.match(code, /ecrecover\(/);
    for (const fn of ['transferFrom', 'approve', 'setApprovalForAll']) {
      assert.match(code, new RegExp(`function ${fn}\\([^)]*\\) external pure \\{\\s*revert Soulbound\\(\\);`), fn);
    }
    for (const relic of RELIC_CATALOG) {
      for (const [k, v] of Object.entries(relic.stats)) {
        if (v !== 0) assert.match(code, new RegExp(`${k}: ${v}\\b`), `${relic.id}.${k}`);
      }
    }
    assert.ok(checkText(src.replace(/Saiyavet/gi, '')).safe, 'contract has no banned terms');
  });

  test('deploy-config.json targets KUB Testnet + local EVM', () => {
    const cfg = JSON.parse(readFileSync(resolve(HERE, '../contracts/deploy-config.json'), 'utf8'));
    assert.equal(cfg.networks.testnet.rpcUrl, 'https://rpc-testnet.bitkubchain.io');
    assert.equal(cfg.networks.testnet.chainId, 25925);
    assert.equal(cfg.networks.testnet.explorerUrl, 'https://testnet.kubscan.com');
    assert.equal(cfg.networks.testnet.currency, 'tKUB');
    assert.equal(cfg.networks.local.rpcUrl, 'http://127.0.0.1:8545');
    assert.equal(cfg.defaultPlayerWallet, DEFAULT_WALLET);
    assert.equal(cfg.compliance.kubPriceWei, '0');
  });
});
