// ไสยเวทย์ (SAIYAVET) — API + compliance + contract-execution tests.   Run: node --test tests/api.test.mjs
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, mkdirSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Readable } from 'node:stream';
import { createServer, createApp, resolveStaticPath, readJsonBody, DEFAULT_PUBLIC_DIR } from '../server/index.mjs';
import {
  computeSeed, keccakHex, mintDigest, onChainRunId, privateKeyToAddress, recoverAddress, renderYantraSVG,
  signDigest, toChecksumAddress, trialDigest, RELIC_CATALOG, ZERO_ADDRESS, utf8Bytes,
  encodeFunctionCall, hexToBytes, bytesToHex, rpcCall, sumRelicStats, GOLDEN_BLESSING_STATS, formatUnits,
} from '../server/saiyavet-service.mjs';
import {
  compileSaiyavet, encodeConstructorArgs, loadSolc, DEFAULT_TOOLCHAIN_DIR, EVM_VERSION, MAX_RUNTIME_BYTES, RECEIPT_POLL_MS,
} from '../contracts/deploy.mjs';
import { checkText, filterAiText, checkValue } from '../server/safety-filter.mjs';
import { deterministicDirector, deterministicLore, normalizeTelemetry, STRATEGIES, VOICE_CUES } from '../server/ai-sponsors.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const DEFAULT_WALLET = '0xF9aeDa8DD4E7ff4F1Ef1312920050DC2f50Ee387';
const WALLET_B = '0x1111111111111111111111111111111111111111';
const HEX32 = /^0x[0-9a-f]{64}$/;

/** Boot an isolated server on an ephemeral port. */
async function boot(options = {}) {
  const server = createServer({ env: {}, deployConfig: { networks: {} }, ...options });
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
  test('defaults to KUB Mainnet (96) in local-sim mode, with USDT + Solana config and sponsor flags', async () => {
    const deployCfg = JSON.parse(readFileSync(resolve(HERE, '../contracts/deploy-config.json'), 'utf8'));
    const app = await boot();
    try {
      const { status, json } = await app.api('/api/saiyavet/config');
      assert.equal(status, 200);
      assert.equal(json.ok, true);
      assert.equal(json.network, 'mainnet');
      assert.equal(json.chainId, 96);
      assert.equal(json.rpcUrl, 'https://rpc.bitkubchain.io');
      assert.equal(json.fallbackRpcUrl, 'https://rpc.kubchain.io');
      assert.equal(json.explorerUrl, 'https://www.kubscan.com');
      assert.equal(json.currency, 'KUB');
      assert.equal(json.eip712.chainId, 96);
      assert.equal(json.selfSubmit, false);
      assert.equal(json.mode, 'local-sim');
      assert.deepEqual(
        { ...json.usdt, blessingStats: undefined },
        {
          address: '0x21CdC3706B8C7B1836Df0E533Dd884069521350B', decimals: 6, blessingPriceUnits: '10000',
          blessingPriceDisplay: '0.01', symbol: 'USDT', utility: 'golden-altar-blessing', blessingStats: undefined,
        },
      );
      assert.deepEqual(json.solana, {
        cluster: 'mainnet-beta',
        rpcUrl: 'https://api.mainnet-beta.solana.com',
        devnetRpcUrl: 'https://api.devnet.solana.com',
        explorerUrl: 'https://solscan.io',
        memoProgramId: 'MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr',
      });
      assert.equal(json.contractAddress, null);
      assert.deepEqual(json.sponsors, { kubChain: true, tencentConfigured: false, elevenLabsConfigured: false });
      assert.equal(json.economy.kubCostToPlayer, '0');
      assert.equal(json.economy.payments, false);
      assert.equal(json.economy.randomRewards, false);
      assert.equal(json.defaultPlayerWallet, DEFAULT_WALLET);
      assert.equal(createApp({ env: {} }).service.getConfig().contractAddress, deployCfg.networks?.mainnet?.contractAddress ?? null);
    } finally {
      await app.close();
    }
  });

  test('reports sponsors configured from env; on-chain mainnet mode needs contract + relayer key', async () => {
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
      assert.equal(json.mode, 'mainnet');
      assert.equal(json.chainId, 96);
      assert.equal(json.contractAddress, '0x5FbDB2315678afecb367f032d93F642f64180aa3');
      assert.equal(json.relayer, privateKeyToAddress(key));
      assert.equal(json.selfSubmit, true);
      assert.equal(json.eip712.verifyingContract, '0x5FbDB2315678afecb367f032d93F642f64180aa3');
    } finally {
      await app.close();
    }
  });

  test('SAIYAVET_NETWORK selects testnet / local; Solana env overrides; bad values fall back', async () => {
    const testnet = createApp({ env: { SAIYAVET_NETWORK: 'testnet', SOLANA_CLUSTER: 'devnet', SOLANA_RPC_URL: 'https://sol.example' } }).service.getConfig();
    assert.equal(testnet.network, 'testnet');
    assert.equal(testnet.chainId, 25925);
    assert.equal(testnet.rpcUrl, 'https://rpc-testnet.bitkubchain.io');
    assert.equal(testnet.explorerUrl, 'https://testnet.kubscan.com');
    assert.equal(testnet.mode, 'local-sim');
    assert.equal(testnet.usdt.address, null);
    assert.equal(testnet.solana.cluster, 'devnet');
    assert.equal(testnet.solana.rpcUrl, 'https://sol.example');
    const onTestnet = createApp({
      env: { SAIYAVET_NETWORK: 'testnet', SAIYAVET_CONTRACT_ADDRESS: '0x5fbdb2315678afecb367f032d93f642f64180aa3', RELAYER_PRIVATE_KEY: `0x${'22'.repeat(32)}` },
    }).service.getConfig();
    assert.equal(onTestnet.mode, 'testnet');
    const local = createApp({ env: { SAIYAVET_NETWORK: 'local' } }).service.getConfig();
    assert.equal(local.chainId, 31337);
    assert.equal(local.rpcUrl, 'http://127.0.0.1:8545');
    const bogus = createApp({ env: { SAIYAVET_NETWORK: 'moon', SOLANA_CLUSTER: 'testnet' } }).service.getConfig();
    assert.equal(bogus.network, 'mainnet');
    assert.equal(bogus.chainId, 96);
    assert.equal(bogus.solana.cluster, 'mainnet-beta');
    // No deploy-config at all → built-in KUB Mainnet defaults.
    const bare = createApp({ env: {}, deployConfig: { networks: {} } }).service.getConfig();
    assert.equal(bare.chainId, 96);
    assert.equal(bare.explorerUrl, 'https://www.kubscan.com');
    assert.equal(formatUnits('10000', 6), '0.01');
    assert.equal(formatUnits(1_500_000n, 6), '1.5');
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
    assert.ok(json.explorerUrl.startsWith('https://www.kubscan.com/'));
    assert.equal(json.ownedRelics.length, 1);
    assert.equal(json.ownedRelics[0].soulbound, true);
    assert.equal(json.onChainStats.summonBps, 3000);
    assert.equal(json.onChainStats.atkBps, 2000);
    assert.match(json.attestationSignature, /^0x[0-9a-f]{130}$/);

    // The attestation must be exactly what SaiyavetRelics.mintRelicWithAttestation verifies.
    const domain = { chainId: 96, verifyingContract: ZERO_ADDRESS };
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
      assert.ok(json.explorerUrl.startsWith('https://www.kubscan.com/'));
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
      const domain = { chainId: 96, verifyingContract: ZERO_ADDRESS };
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
    assert.equal(handler.service.getConfig().chainId, 96);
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
    assert.match(code, /constructor\(address issuer_, address relayer_, address usdtToken_\)/);
    assert.match(code, /function mintRelicSelf\(uint8 relicType, bytes32 runId, uint64 deadline, bytes calldata sig\)/);
    assert.match(code, /function inscribeTrialSelf\(\s*uint8 path,\s*uint8 bossId,\s*uint16 sealMask,\s*bytes32 chantHash,\s*uint32 durationMs,\s*bytes32 runId\s*\)/);
    assert.match(code, /function unlockGoldenBlessing\(bytes32 runId\) external whenNotPaused/);
    assert.match(code, /function _mintRelic\(address player, uint8 relicType, bytes32 runId\) private/);
    for (const fn of ['setUsdtToken(address', 'setTreasury(address', 'setUsdtBlessingPrice(uint256']) {
      assert.match(code, new RegExp(`function ${fn.replace('(', '\\(')} \\w+\\) external onlyOwner`), fn);
    }
    // Tether-safe low-level transferFrom: accepts empty returndata (bridged USDT on KUB returns no bool).
    assert.match(code, /_TRANSFER_FROM = 0x23b872dd/);
    assert.match(code, /\.call\(abi\.encodeWithSelector\(_TRANSFER_FROM, msg\.sender, treasury, price\)\)/);
    assert.match(code, /ret\.length != 0/);
    assert.match(code, /uint256 public usdtBlessingPrice = 10_000;/);
    assert.equal(/\breceive\s*\(|\bfallback\s*\(/.test(code), false, 'no receive/fallback');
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

  test('deploy-config.json targets KUB Mainnet by default, plus KUB Testnet + local EVM', () => {
    const cfg = JSON.parse(readFileSync(resolve(HERE, '../contracts/deploy-config.json'), 'utf8'));
    assert.equal(cfg.defaultNetwork, 'mainnet');
    assert.deepEqual(
      {
        ...cfg.networks.mainnet,
        gasPriceGwei: undefined, contractAddress: undefined, deployedAt: undefined, deployTxHash: undefined,
      },
      {
        name: 'KUB Mainnet', rpcUrl: 'https://rpc.bitkubchain.io', fallbackRpcUrl: 'https://rpc.kubchain.io', chainId: 96,
        explorerUrl: 'https://www.kubscan.com', currency: 'KUB', usdtAddress: '0x21CdC3706B8C7B1836Df0E533Dd884069521350B',
        usdtDecimals: 6, usdtBlessingPriceUnits: '10000', multicall3: '0xcA11bde05977b3631167028862bE2a173976CA11',
        gasPriceGwei: undefined, contractAddress: undefined, deployedAt: undefined, deployTxHash: undefined,
      },
    );
    if (cfg.networks.mainnet.contractAddress === null) {
      assert.equal(cfg.networks.mainnet.deployedAt, null);
      assert.equal(cfg.networks.mainnet.deployTxHash, null);
    } else {
      assert.match(cfg.networks.mainnet.contractAddress, /^0x[0-9a-fA-F]{40}$/);
      assert.match(cfg.networks.mainnet.deployTxHash, /^0x[0-9a-f]{64}$/);
      assert.ok(typeof cfg.networks.mainnet.deployedAt === 'string' && cfg.networks.mainnet.deployedAt.length > 0);
    }
    assert.equal(cfg.networks.local.chainId, 31337);
    assert.equal(cfg.networks.testnet.rpcUrl, 'https://rpc-testnet.bitkubchain.io');
    assert.equal(cfg.networks.testnet.chainId, 25925);
    assert.equal(cfg.networks.testnet.explorerUrl, 'https://testnet.kubscan.com');
    assert.equal(cfg.networks.testnet.currency, 'tKUB');
    assert.equal(cfg.networks.local.rpcUrl, 'http://127.0.0.1:8545');
    assert.equal(cfg.defaultPlayerWallet, DEFAULT_WALLET);
    assert.equal(cfg.compliance.kubPriceWei, '0');
  });
});

// ───────────────────────────── record-proof (KUB tx / USDT blessing / Solana seal) ─────────────────────────────
describe('POST /api/saiyavet/record-proof', () => {
  const WALLET = '0x4444444444444444444444444444444444444444';
  const KUB_TX = `0x${'ab'.repeat(32)}`;
  const BLESS_TX = `0x${'CD'.repeat(32)}`;
  const SOL_SIG = '5VERv8NMvzbJMEkV8xnrLkEaWRtSz9CosKDYjCJjBRnbJLgp8uirBgmQpjKhoR4tjF3ZpRzrFmBV6UjKdiSZkQUW';

  test('records kub-tx, usdt-blessing and solana-seal proofs, and getRelics returns them', async () => {
    const app = await boot();
    try {
      const kub = await app.api('/api/saiyavet/record-proof', { wallet: WALLET.toLowerCase(), kind: 'kub-tx', txHash: KUB_TX, runId: 'r-1' });
      assert.equal(kub.status, 200, JSON.stringify(kub.json));
      assert.equal(kub.json.ok, true);
      assert.equal(kub.json.wallet, WALLET);
      assert.equal(kub.json.kind, 'kub-tx');
      assert.equal(kub.json.txHash, KUB_TX);
      assert.equal(kub.json.explorerUrl, `https://www.kubscan.com/tx/${KUB_TX}`);
      assert.equal(kub.json.goldenBlessing, false);
      assert.equal(kub.json.goldenBlessingTx, null);
      assert.deepEqual(kub.json.solanaSeals, []);
      assert.equal(kub.json.kubTxHashes.length, 1);
      assert.equal(kub.json.kubTxHashes[0].txHash, KUB_TX);
      assert.equal(kub.json.kubTxHashes[0].chainId, 96);

      const bless = await app.api('/api/saiyavet/record-proof', { wallet: WALLET, kind: 'usdt-blessing', txHash: BLESS_TX });
      assert.equal(bless.status, 200, JSON.stringify(bless.json));
      assert.equal(bless.json.goldenBlessing, true);
      assert.equal(bless.json.goldenBlessingTx, BLESS_TX.toLowerCase());
      assert.equal(bless.json.verification, 'unverified', 'no contract configured → recorded but unverified');
      assert.equal(bless.json.explorerUrl, `https://www.kubscan.com/tx/${BLESS_TX.toLowerCase()}`);
      assert.deepEqual(bless.json.onChainStats, GOLDEN_BLESSING_STATS);
      assert.deepEqual(bless.json.kubTxHashes.map((t) => t.kind), ['kub-tx', 'usdt-blessing']);

      const sol = await app.api('/api/saiyavet/record-proof', { wallet: WALLET, kind: 'solana-seal', txHash: SOL_SIG, cluster: 'devnet' });
      assert.equal(sol.status, 200, JSON.stringify(sol.json));
      assert.equal(sol.json.txHash, SOL_SIG);
      assert.equal(sol.json.explorerUrl, `https://solscan.io/tx/${SOL_SIG}?cluster=devnet`);
      assert.equal(sol.json.solanaSeals.length, 1);
      assert.equal(sol.json.solanaSeals[0].signature, SOL_SIG);
      assert.equal(sol.json.solanaSeals[0].cluster, 'devnet');
      // Same shape the frontend sends (web3-solana.js / app.js recordProof): solanaAddress, runId, seed, titleTh.
      const seed = `0x${'5e'.repeat(32)}`;
      const solMain = await app.api('/api/saiyavet/record-proof', {
        wallet: WALLET, kind: 'solana-seal', txHash: SOL_SIG.slice(0, 87), solanaAddress: '4Nd1mYwWzH9pT3kqLqZ8u5VxRrJcHnAbCdEfGhJkLmNo',
        runId: 'victory-1', seed, titleTh: 'ศิลาจารึกเงาจันทร์',
      });
      assert.equal(solMain.status, 200, JSON.stringify(solMain.json));
      assert.equal(solMain.json.explorerUrl, `https://solscan.io/tx/${SOL_SIG.slice(0, 87)}`, 'default cluster mainnet-beta');
      assert.equal(solMain.json.solanaSeals[1].seed, seed);
      assert.equal(solMain.json.solanaSeals[1].titleTh, 'ศิลาจารึกเงาจันทร์');
      assert.equal(solMain.json.solanaSeals[1].runId, 'victory-1');

      // Idempotent: the same hash is not stored twice.
      const again = await app.api('/api/saiyavet/record-proof', { wallet: WALLET, kind: 'kub-tx', txHash: KUB_TX });
      assert.equal(again.json.kubTxHashes.length, 2);

      const relics = (await app.api(`/api/saiyavet/relics?wallet=${WALLET}`)).json;
      assert.equal(relics.goldenBlessing, true);
      assert.equal(relics.goldenBlessingTx, BLESS_TX.toLowerCase());
      assert.equal(relics.solanaSeals.length, 2);
      assert.equal(relics.kubTxHashes.length, 2);
      assert.equal(relics.onChainStats.dmgBps, 1500);
      assert.equal(relics.onChainStats.voiceThresholdDeltaBps, -500);
      // The 4 relic stats themselves are unchanged by the blessing.
      assert.deepEqual(relics.relicsCatalog.map((r) => r.stats), RELIC_CATALOG.map((r) => r.stats));
      const other = (await app.api(`/api/saiyavet/relics?wallet=${DEFAULT_WALLET}`)).json;
      assert.equal(other.goldenBlessing, false);
      assert.deepEqual(other.kubTxHashes, []);
    } finally {
      await app.close();
    }
  });

  test('rejects bad wallet, kind, tx hash format, cluster and unknown fields', async () => {
    const app = await boot();
    try {
      const cases = [
        [{ kind: 'kub-tx', txHash: KUB_TX }, 'INVALID_WALLET'],
        [{ wallet: '0x123', kind: 'kub-tx', txHash: KUB_TX }, 'INVALID_WALLET'],
        [{ wallet: WALLET, kind: 'nft-sale', txHash: KUB_TX }, 'INVALID_KIND'],
        [{ wallet: WALLET, kind: 'kub-tx', txHash: '0x1234' }, 'INVALID_TX_HASH'],
        [{ wallet: WALLET, kind: 'usdt-blessing', txHash: SOL_SIG }, 'INVALID_TX_HASH'],
        [{ wallet: WALLET, kind: 'solana-seal', txHash: KUB_TX }, 'INVALID_TX_HASH'],
        [{ wallet: WALLET, kind: 'solana-seal', txHash: `${SOL_SIG.slice(0, 40)}0OIl` }, 'INVALID_TX_HASH'],
        [{ wallet: WALLET, kind: 'solana-seal', txHash: SOL_SIG, cluster: 'testnet' }, 'INVALID_CLUSTER'],
        [{ wallet: WALLET, kind: 'kub-tx', txHash: KUB_TX, amount: '10000' }, 'UNKNOWN_FIELD'],
        [{ wallet: WALLET, kind: 'kub-tx', txHash: KUB_TX, goldenBlessing: true }, 'UNKNOWN_FIELD'],
        [{ wallet: WALLET, kind: 'kub-tx', txHash: KUB_TX, seed: '0x12' }, 'INVALID_FIELD'],
        [{ wallet: WALLET, kind: 'solana-seal', txHash: SOL_SIG, solanaAddress: '0xabc' }, 'INVALID_SOLANA_ADDRESS'],
      ];
      const unsafe = await app.api('/api/saiyavet/record-proof', { wallet: WALLET, kind: 'kub-tx', txHash: KUB_TX, titleTh: 'Rasengan of Naruto' });
      assert.equal(unsafe.status, 422);
      assert.equal(unsafe.json.error, 'SAFETY_BLOCKED');
      for (const [body, error] of cases) {
        const res = await app.api('/api/saiyavet/record-proof', body);
        assert.equal(res.status, 400, JSON.stringify(body));
        assert.equal(res.json.error, error, JSON.stringify(body));
      }
      assert.equal((await app.api('/api/saiyavet/record-proof')).status, 405);
      assert.equal((await app.api(`/api/saiyavet/relics?wallet=${WALLET}`)).json.goldenBlessing, false, 'nothing recorded');
    } finally {
      await app.close();
    }
  });

  test('usdt-blessing is checked on-chain via hasGoldenBlessing when a contract is configured', async () => {
    const calls = [];
    let blessed = false;
    const fetchImpl = async (url, init) => {
      const req = JSON.parse(init.body);
      calls.push({ url, req });
      const result = `0x${(blessed ? 1n : 0n).toString(16).padStart(64, '0')}`;
      return new Response(JSON.stringify({ jsonrpc: '2.0', id: req.id, result }), { status: 200 });
    };
    const contract = '0x5FbDB2315678afecb367f032d93F642f64180aa3';
    const app = await boot({ env: { SAIYAVET_CONTRACT_ADDRESS: contract }, fetchImpl });
    try {
      const no = await app.api('/api/saiyavet/record-proof', { wallet: WALLET, kind: 'usdt-blessing', txHash: BLESS_TX });
      assert.equal(no.status, 409);
      assert.equal(no.json.error, 'BLESSING_NOT_ON_CHAIN');
      assert.equal(calls[0].url, 'https://rpc.bitkubchain.io');
      assert.equal(calls[0].req.method, 'eth_call');
      assert.equal(calls[0].req.params[0].to, contract);
      assert.equal(calls[0].req.params[0].data, encodeFunctionCall('hasGoldenBlessing(address)', ['address'], [WALLET]));
      blessed = true;
      const yes = await app.api('/api/saiyavet/record-proof', { wallet: WALLET, kind: 'usdt-blessing', txHash: BLESS_TX });
      assert.equal(yes.status, 200, JSON.stringify(yes.json));
      assert.equal(yes.json.verification, 'on-chain');
      assert.equal(yes.json.goldenBlessing, true);
    } finally {
      await app.close();
    }
  });
});

// ───────────────────────────── Vercel serverless handler ─────────────────────────────
describe('Vercel api/saiyavet/[...path].mjs', () => {
  /** Minimal Vercel-style req/res: req.body is already parsed and the stream is drained. */
  function vercelReq({ method = 'GET', url, body, query, headers = {} }) {
    const req = Readable.from([]);
    req.resume();
    Object.assign(req, { method, url, headers: { host: 'saiyavet.vercel.app', ...headers }, query: query ?? {} });
    if (body !== undefined) req.body = body;
    return req;
  }
  function vercelRes() {
    const res = { statusCode: 200, headers: {}, chunks: [] };
    res.writeHead = (status, headers) => {
      res.statusCode = status;
      Object.assign(res.headers, headers);
      res.headersSent = true;
      return res;
    };
    res.setHeader = (k, v) => {
      res.headers[k.toLowerCase()] = v;
    };
    res.end = (chunk) => {
      if (chunk) res.chunks.push(Buffer.from(chunk));
      res.done = true;
    };
    res.destroy = () => {};
    res.json = () => JSON.parse(Buffer.concat(res.chunks).toString('utf8'));
    return res;
  }

  test('reuses one createApp() singleton and handles pre-parsed req.body', async () => {
    const mod = await import(pathToFileURL(resolve(HERE, '../api/saiyavet/[...path].mjs')).href);
    const handler = mod.default;
    assert.equal(typeof handler, 'function');

    const cfgRes = vercelRes();
    await handler(vercelReq({ url: '/api/saiyavet/config', query: { path: ['config'] } }), cfgRes);
    assert.equal(cfgRes.statusCode, 200);
    assert.equal(cfgRes.json().chainId, 96);
    assert.equal(cfgRes.headers['permissions-policy'], 'camera=(self), microphone=(self)');

    const wallet = '0x5555555555555555555555555555555555555555';
    const proof = vercelRes();
    await handler(
      vercelReq({ method: 'POST', url: '/api/saiyavet/record-proof', body: { wallet, kind: 'kub-tx', txHash: `0x${'12'.repeat(32)}` } }),
      proof,
    );
    assert.equal(proof.statusCode, 200, JSON.stringify(proof.json()));
    assert.equal(proof.json().kubTxHashes.length, 1);

    // Same warm instance → state is visible. The URL lost its path (rewrite) → rebuilt from req.query.path.
    const relics = vercelRes();
    await handler(vercelReq({ url: '/api/saiyavet/[...path]', query: { path: ['relics'], wallet } }), relics);
    assert.equal(relics.statusCode, 200, JSON.stringify(relics.json()));
    assert.equal(relics.json().wallet, wallet);
    assert.equal(relics.json().kubTxHashes.length, 1);

    const mint = vercelRes();
    await handler(
      vercelReq({ method: 'POST', url: '/api/saiyavet/mint-relic', body: JSON.stringify({ wallet, relicId: 'takrud', runId: 'vercel-1' }) }),
      mint,
    );
    assert.equal(mint.statusCode, 200, JSON.stringify(mint.json()));
    assert.equal(mint.json().attestation.domain.chainId, 96);

    const bad = vercelRes();
    const badReq = vercelReq({ method: 'POST', url: '/api/saiyavet/inscribe' });
    Object.defineProperty(badReq, 'body', { get() { throw new SyntaxError('Invalid JSON'); } });
    await handler(badReq, bad);
    assert.equal(bad.statusCode, 400);
    assert.equal(bad.json().error, 'INVALID_JSON');
  });

  test('readJsonBody: parsed object, string, Buffer, array, and plain Node streams', async () => {
    assert.deepEqual(await readJsonBody({ body: { a: 1 } }), { a: 1 });
    assert.deepEqual(await readJsonBody({ body: '{"b":2}' }), { b: 2 });
    assert.deepEqual(await readJsonBody({ body: Buffer.from('{"c":3}') }), { c: 3 });
    assert.deepEqual(await readJsonBody({ body: '' }), {});
    await assert.rejects(readJsonBody({ body: [1, 2] }), { code: 'INVALID_JSON' });
    await assert.rejects(readJsonBody({ body: '{nope' }), { code: 'INVALID_JSON' });
    assert.deepEqual(await readJsonBody(Readable.from([Buffer.from('{"d":'), Buffer.from('4}')])), { d: 4 });
  });

  test('vercel.json serves public/game, bundles deploy-config.json and sets camera/mic + nosniff headers', () => {
    const v = JSON.parse(readFileSync(resolve(HERE, '../vercel.json'), 'utf8'));
    assert.equal(v.outputDirectory, 'public/game');
    const fn = v.functions['api/saiyavet/[...path].mjs'];
    assert.ok(fn, 'function config present');
    assert.match(fn.includeFiles, /contracts\/deploy-config\.json/);
    const headers = Object.fromEntries(v.headers.flatMap((h) => h.headers).map((h) => [h.key, h.value]));
    assert.equal(headers['Permissions-Policy'], 'camera=(self), microphone=(self)');
    assert.equal(headers['X-Content-Type-Options'], 'nosniff');
    assert.ok(existsSync(resolve(HERE, '../public/game/index.html')));
  });
});

// ───────────────────────────── RPC fallback + Cloudflare 403/429 backoff ─────────────────────────────
describe('rpcCall fallback + backoff', () => {
  const ok = (result) => new Response(JSON.stringify({ jsonrpc: '2.0', id: 1, result }), { status: 200 });

  test('retries 403/429 with backoff (honouring Retry-After), then falls back to fallbackRpcUrl', async () => {
    const seen = [];
    const sleeps = [];
    const fetchImpl = async (url) => {
      seen.push(url);
      if (url === 'https://primary') return new Response('error code: 1006', { status: seen.length === 1 ? 429 : 403, headers: seen.length === 1 ? { 'retry-after': '2' } : {} });
      return ok('0x60');
    };
    const result = await rpcCall('https://primary', 'eth_chainId', [], {
      fetchImpl, fallbackRpcUrl: 'https://fallback', retries: 2, backoffMs: 5000, sleep: async (ms) => sleeps.push(ms),
    });
    assert.equal(result, '0x60');
    assert.deepEqual(seen, ['https://primary', 'https://primary', 'https://primary', 'https://fallback']);
    assert.deepEqual(sleeps, [2000, 10000]);
  });

  test('network errors switch endpoints at once; JSON-RPC errors are not retried', async () => {
    const seen = [];
    const fetchImpl = async (url) => {
      seen.push(url);
      if (url === 'https://primary') throw new TypeError('fetch failed');
      return new Response(JSON.stringify({ jsonrpc: '2.0', id: 1, error: { code: 3, message: 'execution reverted', data: '0xdeadbeef' } }), { status: 200 });
    };
    await assert.rejects(
      rpcCall('https://primary', 'eth_call', [], { fetchImpl, fallbackRpcUrl: 'https://fallback', sleep: async () => {} }),
      (err) => err.rpcError?.data === '0xdeadbeef' && /execution reverted/.test(err.message),
    );
    assert.deepEqual(seen, ['https://primary', 'https://fallback']);
    await assert.rejects(
      rpcCall('https://a', 'eth_chainId', [], { fetchImpl: async () => new Response('', { status: 403 }), retries: 1, sleep: async () => {} }),
      /HTTP 403/,
    );
  });

  test('deploy.mjs uses istanbul, 5 s receipt polling, (issuer, relayer, usdt) constructor and legacy txs', () => {
    assert.equal(EVM_VERSION, 'istanbul');
    assert.equal(RECEIPT_POLL_MS, 5000);
    const src = readFileSync(resolve(HERE, '../contracts/deploy.mjs'), 'utf8');
    assert.equal(/evmVersion:\s*'paris'|'paris'/.test(src), false, 'no paris target left');
    assert.match(src, /fallbackRpcUrl/);
    assert.match(src, /rpc\('eth_gasPrice'\)/);
    assert.equal(/gasPrice:\s*\d/.test(src), false, 'gasPrice never hardcoded');
    const issuer = '0x1111111111111111111111111111111111111111';
    const relayer = '0x2222222222222222222222222222222222222222';
    const usdt = '0x21CdC3706B8C7B1836Df0E533Dd884069521350B';
    const args = encodeConstructorArgs(issuer, relayer, usdt);
    assert.equal(args.length, 192);
    assert.equal(args.slice(128), usdt.slice(2).toLowerCase().padStart(64, '0'));
    assert.equal(encodeConstructorArgs(issuer, relayer, null).slice(128), '0'.repeat(64));
  });
});

// ───────────────────────────── istanbul compile + local EVM execution ─────────────────────────────
/**
 * solc 0.8.28 + @ethereumjs/evm live in a scratch toolchain folder (never in package.json):
 * <os tmp>/saiyavet-evm-toolchain, or SAIYAVET_SOLC_DIR. It is installed on first run unless
 * SAIYAVET_NO_TOOLCHAIN_INSTALL=1; without it (offline) these tests skip.
 */
const TOOLCHAIN_DIR = process.env.SAIYAVET_SOLC_DIR || DEFAULT_TOOLCHAIN_DIR;
const TOOLCHAIN_PKGS = ['solc@0.8.28', '@ethereumjs/evm@10.1.3', '@ethereumjs/common@10.1.3', '@ethereumjs/util@10.1.3'];

function loadToolchain() {
  const req = createRequire(join(TOOLCHAIN_DIR, 'package.json'));
  const tryLoad = () => {
    try {
      return { solc: req('solc'), evm: req('@ethereumjs/evm'), common: req('@ethereumjs/common'), util: req('@ethereumjs/util') };
    } catch {
      return null;
    }
  };
  let tc = tryLoad();
  if (!tc && process.env.SAIYAVET_NO_TOOLCHAIN_INSTALL !== '1') {
    mkdirSync(TOOLCHAIN_DIR, { recursive: true });
    if (!existsSync(join(TOOLCHAIN_DIR, 'package.json'))) {
      writeFileSync(join(TOOLCHAIN_DIR, 'package.json'), '{"name":"saiyavet-evm-toolchain","private":true}\n');
    }
    spawnSync('npm', ['install', '--no-audit', '--no-fund', '--prefix', TOOLCHAIN_DIR, ...TOOLCHAIN_PKGS], {
      stdio: 'ignore', shell: process.platform === 'win32', timeout: 300_000,
    });
    tc = tryLoad();
  }
  return tc;
}

const MOCK_TOKENS_SOL = `// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;
/// Tether-style token: approve/transferFrom return NOTHING (like USDT and bridged USDT on KUB).
contract TetherLikeUSDT {
    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;
    function decimals() external pure returns (uint8) { return 6; }
    function mint(address to, uint256 amount) external { balanceOf[to] += amount; }
    function approve(address spender, uint256 amount) external { allowance[msg.sender][spender] = amount; }
    function transferFrom(address from, address to, uint256 amount) external {
        require(allowance[from][msg.sender] >= amount, "allowance");
        require(balanceOf[from] >= amount, "balance");
        allowance[from][msg.sender] -= amount;
        balanceOf[from] -= amount;
        balanceOf[to] += amount;
    }
}
/// Returns false instead of reverting.
contract FalseReturnToken {
    function transferFrom(address, address, uint256) external pure returns (bool) { return false; }
}
`;

describe('SaiyavetRelics.sol · istanbul build + local EVM (chainId 96)', () => {
  const tc = loadToolchain();
  const skip = tc ? false : `solc/EVM toolchain unavailable in ${TOOLCHAIN_DIR} (offline?)`;
  const ISSUER_KEY = '0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d'; // Anvil #1 (test only)
  const PLAYER_KEY = '0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a'; // Anvil #2 (test only)
  const OWNER = '0x00000000000000000000000000000000000000A1';
  const RELAYER = '0x00000000000000000000000000000000000000B2';
  const PLAYER = privateKeyToAddress(PLAYER_KEY);
  const PLAYER2 = '0x00000000000000000000000000000000000000C3';
  const ISSUER = privateKeyToAddress(ISSUER_KEY);
  const NOW = 1_765_000_000n;

  let compiled;
  let evm;
  let relics;
  let usdt;
  const sel = (sig) => keccakHex(utf8Bytes(sig)).slice(0, 10);
  const word = (hex, i) => BigInt(`0x${hex.slice(2 + i * 64, 2 + (i + 1) * 64)}`);
  const addr = (a) => new tc.util.Address(hexToBytes(a));
  const bytes32 = (text) => keccakHex(utf8Bytes(text));

  async function call(from, to, signature, types = [], values = [], extra = {}) {
    const res = await evm.runCall({
      caller: addr(from), origin: addr(from), to: to ? addr(to) : undefined,
      data: hexToBytes(encodeFunctionCall(signature, types, values)), gasLimit: 10_000_000n,
      block: { header: { number: 1n, coinbase: addr(ZERO_ADDRESS), timestamp: NOW, difficulty: 0n, prevRandao: new Uint8Array(32), gasLimit: 30_000_000n, baseFeePerGas: undefined } },
      ...extra,
    });
    const out = bytesToHex(res.execResult.returnValue);
    return { ok: !res.execResult.exceptionError, out, logs: res.execResult.logs ?? [], error: res.execResult.exceptionError?.error };
  }
  async function expectRevert(promise, errorSig) {
    const r = await promise;
    assert.equal(r.ok, false, `expected revert ${errorSig}`);
    if (errorSig) assert.equal(r.out.slice(0, 10), sel(errorSig), `revert selector ${r.out.slice(0, 10)} ≠ ${errorSig}`);
    return r;
  }
  async function deploy(from, bytecode, argsHex = '') {
    const res = await evm.runCall({ caller: addr(from), data: hexToBytes(bytecode + argsHex), gasLimit: 15_000_000n });
    assert.equal(res.execResult.exceptionError, undefined, `deploy failed: ${res.execResult.exceptionError?.error}`);
    return toChecksumAddress(res.createdAddress.toString());
  }
  const view = (to, sig, types, values) => call(PLAYER2, to, sig, types, values);

  before(async () => {
    if (skip) return;
    const solc = await loadSolc({ toolchainDir: TOOLCHAIN_DIR });
    compiled = compileSaiyavet(solc, readFileSync(resolve(HERE, '../contracts/SaiyavetRelics.sol'), 'utf8'));
    const mocks = JSON.parse(solc.compile(JSON.stringify({
      language: 'Solidity',
      sources: { 'Mocks.sol': { content: MOCK_TOKENS_SOL } },
      settings: { optimizer: { enabled: true, runs: 200 }, evmVersion: 'istanbul', outputSelection: { '*': { '*': ['evm.bytecode.object'] } } },
    })));
    assert.deepEqual((mocks.errors ?? []).filter((e) => e.severity === 'error'), []);
    const common = tc.common.createCustomCommon({ chainId: 96 }, tc.common.Mainnet, { hardfork: tc.common.Hardfork.Istanbul });
    evm = await tc.evm.createEVM({ common });
    usdt = await deploy(OWNER, `0x${mocks.contracts['Mocks.sol'].TetherLikeUSDT.evm.bytecode.object}`);
    relics = await deploy(OWNER, compiled.bytecode, encodeConstructorArgs(ISSUER, RELAYER, usdt));
    compiled.falseToken = await deploy(OWNER, `0x${mocks.contracts['Mocks.sol'].FalseReturnToken.evm.bytecode.object}`);
    compiled.noUsdtRelics = await deploy(OWNER, compiled.bytecode, encodeConstructorArgs(ISSUER, RELAYER, null));
  });

  test('compiles for istanbul with 0 warnings; runtime ≤ 24,576 bytes; runs on an istanbul EVM', { skip }, async () => {
    assert.equal(compiled.ok, true, JSON.stringify(compiled.errors));
    assert.equal(compiled.evmVersion, 'istanbul');
    assert.match(compiled.compiler, /^0\.8\.28\+/);
    assert.deepEqual(compiled.warnings.map((w) => w.formattedMessage), []);
    assert.ok(compiled.runtimeSize <= MAX_RUNTIME_BYTES, `runtime ${compiled.runtimeSize} bytes`);
    console.log(`# SaiyavetRelics runtime bytecode: ${compiled.runtimeSize} bytes (limit ${MAX_RUNTIME_BYTES}), initcode ${compiled.initSize} bytes`);
    const code = bytesToHex(await evm.stateManager.getCode(addr(relics)));
    assert.equal((code.length - 2) / 2, compiled.runtimeSize);
    // Constructor state.
    assert.equal(word((await view(relics, 'usdtToken()')).out, 0), BigInt(usdt));
    assert.equal(word((await view(relics, 'treasury()')).out, 0), BigInt(OWNER));
    assert.equal(word((await view(relics, 'owner()')).out, 0), BigInt(OWNER));
    assert.equal(word((await view(relics, 'issuer()')).out, 0), BigInt(ISSUER));
    assert.equal(word((await view(relics, 'usdtBlessingPrice()')).out, 0), 10_000n);
    assert.equal(word((await view(relics, 'KUB_PRICE()')).out, 0), 0n);
    assert.equal(word((await view(relics, 'locked(uint256)', ['uint256'], [1])).out, 0), 1n);
    assert.equal(word((await view(relics, 'isRelayer(address)', ['address'], [RELAYER])).out, 0), 1n);
  });

  test('rejects native KUB: value transfers to any function revert (no payable/receive/fallback)', { skip }, async () => {
    await expectRevert(call(PLAYER, relics, 'unlockGoldenBlessing(bytes32)', ['bytes32'], [bytes32('pay')], { value: 1n, skipBalance: true }));
    const plain = await evm.runCall({ caller: addr(PLAYER), to: addr(relics), value: 1n, skipBalance: true, gasLimit: 100_000n });
    assert.ok(plain.execResult.exceptionError, 'plain KUB transfer reverts');
  });

  test('unlockGoldenBlessing pulls 0.01 USDT from a Tether-style (no bool) token into the treasury', { skip }, async () => {
    const runId = bytes32('bless-1');
    assert.ok((await call(OWNER, usdt, 'mint(address,uint256)', ['address', 'uint256'], [PLAYER, 1_000_000])).ok);
    // Not approved yet → the token reverts → UsdtTransferFailed, and nothing is recorded.
    await expectRevert(call(PLAYER, relics, 'unlockGoldenBlessing(bytes32)', ['bytes32'], [runId]), 'UsdtTransferFailed()');
    assert.equal(word((await view(relics, 'consumedRun(bytes32)', ['bytes32'], [runId])).out, 0), 0n);

    assert.ok((await call(PLAYER, usdt, 'approve(address,uint256)', ['address', 'uint256'], [relics, 10_000])).ok);
    const r = await call(PLAYER, relics, 'unlockGoldenBlessing(bytes32)', ['bytes32'], [runId]);
    assert.equal(r.ok, true, r.error);
    assert.equal(word((await view(usdt, 'balanceOf(address)', ['address'], [PLAYER])).out, 0), 990_000n);
    assert.equal(word((await view(usdt, 'balanceOf(address)', ['address'], [OWNER])).out, 0), 10_000n, 'treasury got 0.01 USDT');
    assert.equal(word((await view(relics, 'hasGoldenBlessing(address)', ['address'], [PLAYER])).out, 0), 1n);
    assert.equal(word((await view(relics, 'totalUsdtBlessings()')).out, 0), 1n);
    assert.equal(word((await view(relics, 'consumedRun(bytes32)', ['bytes32'], [runId])).out, 0), 1n);
    const ev = r.logs.find((l) => bytesToHex(l[1][0]) === keccakHex(utf8Bytes('GoldenBlessingUnlocked(address,uint256,bytes32)')));
    assert.ok(ev, 'GoldenBlessingUnlocked emitted');
    assert.equal(BigInt(bytesToHex(ev[1][1])), BigInt(PLAYER));
    assert.equal(bytesToHex(ev[1][2]), runId);
    assert.equal(BigInt(bytesToHex(ev[2])), 10_000n);

    // Once per wallet; runIds cannot be replayed.
    await call(PLAYER, usdt, 'approve(address,uint256)', ['address', 'uint256'], [relics, 10_000]);
    await expectRevert(call(PLAYER, relics, 'unlockGoldenBlessing(bytes32)', ['bytes32'], [bytes32('bless-2')]), 'BlessingAlreadyUnlocked(address)');
    await expectRevert(call(PLAYER2, relics, 'unlockGoldenBlessing(bytes32)', ['bytes32'], [runId]), 'RunAlreadyConsumed(bytes32)');
  });

  test('getPlayerRelicStats adds the fixed Golden Blessing bonus on top of relics', { skip }, async () => {
    const stats = async (who) => {
      const out = (await view(relics, 'getPlayerRelicStats(address)', ['address'], [who])).out;
      return Object.fromEntries(Object.keys(GOLDEN_BLESSING_STATS).map((k, i) => [k, Number(BigInt.asIntN(256, word(out, i)))]));
    };
    assert.deepEqual(await stats(PLAYER), GOLDEN_BLESSING_STATS);
    assert.deepEqual(await stats(PLAYER2), sumRelicStats([]));
    for (const relic of RELIC_CATALOG) {
      const out = (await view(relics, 'relicStats(uint8)', ['uint8'], [relic.relicType])).out;
      const onChain = Object.fromEntries(Object.keys(relic.stats).map((k, i) => [k, Number(BigInt.asIntN(256, word(out, i)))]));
      assert.deepEqual(onChain, relic.stats, `${relic.id} stats unchanged`);
    }
    compiled.statsOf = stats;
  });

  test('mintRelicSelf: the player submits the issuer attestation from their own wallet', { skip }, async () => {
    const domain = { chainId: 96, verifyingContract: relics };
    const runId = onChainRunId('mint', 'self-1');
    const deadline = Number(NOW) + 3600;
    const { signature } = signDigest(mintDigest(domain, { player: PLAYER, relicType: 0, runId, deadline }), ISSUER_KEY);
    const args = [['uint8', 'bytes32', 'uint64', 'bytes'], [0, runId, deadline, signature]];
    // Someone else cannot use the player's attestation.
    await expectRevert(call(PLAYER2, relics, 'mintRelicSelf(uint8,bytes32,uint64,bytes)', ...args), 'InvalidSignature()');
    const r = await call(PLAYER, relics, 'mintRelicSelf(uint8,bytes32,uint64,bytes)', ...args);
    assert.equal(r.ok, true, r.error);
    assert.equal(word(r.out, 0), 1n, 'tokenId 1');
    assert.equal(word((await view(relics, 'ownerOf(uint256)', ['uint256'], [1])).out, 0), BigInt(PLAYER));
    assert.equal(word((await view(relics, 'relicTokenOf(address,uint8)', ['address', 'uint8'], [PLAYER, 0])).out, 0), 1n);
    await expectRevert(call(PLAYER, relics, 'mintRelicSelf(uint8,bytes32,uint64,bytes)', ...args), 'RelicAlreadyOwned(address,uint8)');
    // Blessing + Meed Mor: dmg 2500+1500, crit 1500+1000, +20 MP, -5% voice threshold.
    assert.deepEqual(await compiled.statsOf(PLAYER), { ...sumRelicStats([0], { goldenBlessing: true }) });
    assert.equal((await compiled.statsOf(PLAYER)).dmgBps, 4000);
    // Expired attestations are refused.
    const old = signDigest(mintDigest(domain, { player: PLAYER, relicType: 1, runId: bytes32('old'), deadline: Number(NOW) - 1 }), ISSUER_KEY);
    await expectRevert(
      call(PLAYER, relics, 'mintRelicSelf(uint8,bytes32,uint64,bytes)', ['uint8', 'bytes32', 'uint64', 'bytes'], [1, bytes32('old'), Number(NOW) - 1, old.signature]),
      'AttestationExpired(uint64)',
    );
    // The relayer path still works and shares the refactored _mintRelic.
    const rRun = onChainRunId('mint', 'relay-1');
    const rSig = signDigest(mintDigest(domain, { player: PLAYER2, relicType: 3, runId: rRun, deadline }), ISSUER_KEY).signature;
    const relayArgs = [['address', 'uint8', 'bytes32', 'uint64', 'bytes'], [PLAYER2, 3, rRun, deadline, rSig]];
    await expectRevert(call(PLAYER2, relics, 'mintRelicWithAttestation(address,uint8,bytes32,uint64,bytes)', ...relayArgs), 'NotRelayer()');
    const relayed = await call(RELAYER, relics, 'mintRelicWithAttestation(address,uint8,bytes32,uint64,bytes)', ...relayArgs);
    assert.equal(relayed.ok, true, relayed.error);
    assert.equal(word(relayed.out, 0), 2n);
    assert.equal(word((await view(relics, 'totalSupply()')).out, 0), 2n);
    await expectRevert(call(PLAYER2, relics, 'transferFrom(address,address,uint256)', ['address', 'address', 'uint256'], [PLAYER2, PLAYER, 2]), 'Soulbound()');
  });

  test('inscribeTrialSelf stores a deterministic seed for msg.sender and blocks replays', { skip }, async () => {
    const chantHash = keccakHex(utf8Bytes('ลมหายใจแห่งศิลา'));
    const runId = onChainRunId('inscribe', 'self-trial-1');
    const types = ['uint8', 'uint8', 'uint16', 'bytes32', 'uint32', 'bytes32'];
    const r = await call(PLAYER, relics, 'inscribeTrialSelf(uint8,uint8,uint16,bytes32,uint32,bytes32)', types, [2, 1, 0b1011, chantHash, 42000, runId]);
    assert.equal(r.ok, true, r.error);
    assert.equal(word(r.out, 0), 1n, 'inscriptionId 1');
    const seed = `0x${r.out.slice(66, 130)}`;
    const expected = computeSeed({ chainId: 96, verifyingContract: relics }, { player: PLAYER, path: 2, bossId: 1, sealMask: 0b1011, chantHash, durationMs: 42000, runId });
    assert.equal(seed, expected, 'seed matches the JS mirror (chainId 96)');
    assert.ok(r.logs.some((l) => bytesToHex(l[1][0]) === keccakHex(utf8Bytes('TrialInscribed(uint256,address,uint8,uint8,uint16,bytes32,uint32,bytes32,bytes32)'))));
    assert.equal(word((await view(relics, 'consumedRun(bytes32)', ['bytes32'], [runId])).out, 0), 1n);
    assert.equal(word((await view(relics, 'inscriptionCount()')).out, 0), 1n);
    // inscriptionSVG renders exactly the JS mirror.
    const svgOut = (await view(relics, 'inscriptionSVG(uint256)', ['uint256'], [1])).out;
    const len = Number(word(svgOut, 1));
    assert.equal(Buffer.from(svgOut.slice(130, 130 + len * 2), 'hex').toString('utf8'), renderYantraSVG(seed, 2));
    await expectRevert(call(PLAYER2, relics, 'inscribeTrialSelf(uint8,uint8,uint16,bytes32,uint32,bytes32)', types, [2, 1, 0b1011, chantHash, 42000, runId]), 'RunAlreadyConsumed(bytes32)');
    await expectRevert(call(PLAYER, relics, 'inscribeTrialSelf(uint8,uint8,uint16,bytes32,uint32,bytes32)', types, [4, 1, 0, chantHash, 1, bytes32('p4')]), 'InvalidPath(uint8)');
  });

  test('owner USDT admin: setters, zero-address checks, unconfigured + false-returning tokens', { skip }, async () => {
    await expectRevert(call(PLAYER, relics, 'setUsdtBlessingPrice(uint256)', ['uint256'], [0]), 'NotOwner()');
    await expectRevert(call(PLAYER, relics, 'setTreasury(address)', ['address'], [PLAYER]), 'NotOwner()');
    await expectRevert(call(OWNER, relics, 'setTreasury(address)', ['address'], [ZERO_ADDRESS]), 'ZeroAddress()');
    await expectRevert(call(OWNER, relics, 'setUsdtToken(address)', ['address'], [ZERO_ADDRESS]), 'ZeroAddress()');
    await expectRevert(call(PLAYER2, compiled.noUsdtRelics, 'unlockGoldenBlessing(bytes32)', ['bytes32'], [bytes32('nousdt')]), 'UsdtNotConfigured()');

    assert.ok((await call(OWNER, relics, 'setUsdtToken(address)', ['address'], [compiled.falseToken])).ok);
    await expectRevert(call(PLAYER2, relics, 'unlockGoldenBlessing(bytes32)', ['bytes32'], [bytes32('false-1')]), 'UsdtTransferFailed()');
    // An EOA as "token" would make transferFrom a silent no-op, so it is treated as not configured.
    assert.ok((await call(OWNER, relics, 'setUsdtToken(address)', ['address'], [PLAYER])).ok);
    await expectRevert(call(PLAYER2, relics, 'unlockGoldenBlessing(bytes32)', ['bytes32'], [bytes32('eoa-1')]), 'UsdtNotConfigured()');

    assert.ok((await call(OWNER, relics, 'setUsdtToken(address)', ['address'], [usdt])).ok);
    assert.ok((await call(OWNER, relics, 'setTreasury(address)', ['address'], [RELAYER])).ok);
    assert.ok((await call(OWNER, relics, 'setUsdtBlessingPrice(uint256)', ['uint256'], [20_000])).ok);
    assert.equal(word((await view(relics, 'usdtBlessingPrice()')).out, 0), 20_000n);
    await call(OWNER, usdt, 'mint(address,uint256)', ['address', 'uint256'], [PLAYER2, 20_000]);
    await call(PLAYER2, usdt, 'approve(address,uint256)', ['address', 'uint256'], [relics, 20_000]);
    assert.ok((await call(PLAYER2, relics, 'unlockGoldenBlessing(bytes32)', ['bytes32'], [bytes32('bless-p2')])).ok);
    assert.equal(word((await view(usdt, 'balanceOf(address)', ['address'], [RELAYER])).out, 0), 20_000n, 'new treasury paid');

    // Paused contract blocks player actions.
    assert.ok((await call(OWNER, relics, 'pause()')).ok);
    await expectRevert(call(PLAYER, relics, 'inscribeTrialSelf(uint8,uint8,uint16,bytes32,uint32,bytes32)', ['uint8', 'uint8', 'uint16', 'bytes32', 'uint32', 'bytes32'], [0, 0, 0, bytes32('c'), 1, bytes32('paused')]), 'ContractPaused()');
    assert.ok((await call(OWNER, relics, 'unpause()')).ok);
  });
});
