// ไสยเวทย์ (SAIYAVET) — game service + zero-dependency EVM toolkit.
//
// Everything here uses only Node built-ins:
//   • keccak256, secp256k1 ECDSA (RFC 6979, low-s), ecrecover, EIP-55 checksums
//   • ABI encoding, EIP-712 digests matching contracts/SaiyavetRelics.sol
//   • RLP + EIP-155 legacy transaction signing, JSON-RPC client (used by the relayer + deploy.mjs)
//   • a JS mirror of the contract's deterministic seed / yantra SVG / relic stats
//   • the in-game Taba ledger: players spend ONLY earned Taba; the player pays 0 KUB because
//     the relayer sponsors gas.

import { createHmac } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkText } from './safety-filter.mjs';
import { createAiSponsors } from './ai-sponsors.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
export const DEPLOY_CONFIG_PATH = resolve(HERE, '../contracts/deploy-config.json');

// ═════════════════════════════ bytes ═════════════════════════════
export function hexToBytes(hex) {
  let h = String(hex).trim();
  if (h.startsWith('0x') || h.startsWith('0X')) h = h.slice(2);
  if (h.length % 2) h = `0${h}`;
  if (!/^[0-9a-fA-F]*$/.test(h)) throw new TypeError(`invalid hex: ${String(hex).slice(0, 20)}`);
  const out = new Uint8Array(h.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(h.slice(i * 2, i * 2 + 2), 16);
  return out;
}

export function bytesToHex(bytes) {
  return `0x${Buffer.from(bytes).toString('hex')}`;
}

export function utf8Bytes(text) {
  return new Uint8Array(Buffer.from(String(text), 'utf8'));
}

export function concatBytes(...parts) {
  const arrays = parts.map((p) => (p instanceof Uint8Array ? p : Uint8Array.from(p)));
  const out = new Uint8Array(arrays.reduce((n, a) => n + a.length, 0));
  let off = 0;
  for (const a of arrays) {
    out.set(a, off);
    off += a.length;
  }
  return out;
}

export function bigToBytes(value, length = 32) {
  let v = BigInt(value);
  if (v < 0n) throw new RangeError('negative value');
  const out = new Uint8Array(length);
  for (let i = length - 1; i >= 0; i--) {
    out[i] = Number(v & 0xffn);
    v >>= 8n;
  }
  if (v !== 0n) throw new RangeError(`value does not fit in ${length} bytes`);
  return out;
}

function bigToMinimalBytes(value) {
  let v = BigInt(value);
  const bytes = [];
  while (v > 0n) {
    bytes.unshift(Number(v & 0xffn));
    v >>= 8n;
  }
  return Uint8Array.from(bytes);
}

export function bytesToBig(bytes) {
  return bytes.length ? BigInt(bytesToHex(bytes)) : 0n;
}

// ═════════════════════════════ keccak256 ═════════════════════════════
const M64 = (1n << 64n) - 1n;
const KECCAK_RC = [
  0x0000000000000001n, 0x0000000000008082n, 0x800000000000808an, 0x8000000080008000n,
  0x000000000000808bn, 0x0000000080000001n, 0x8000000080008081n, 0x8000000000008009n,
  0x000000000000008an, 0x0000000000000088n, 0x0000000080008009n, 0x000000008000000an,
  0x000000008000808bn, 0x800000000000008bn, 0x8000000000008089n, 0x8000000000008003n,
  0x8000000000008002n, 0x8000000000000080n, 0x000000000000800an, 0x800000008000000an,
  0x8000000080008081n, 0x8000000000008080n, 0x0000000080000001n, 0x8000000080008008n,
];
const KECCAK_ROT = [
  [0, 36, 3, 41, 18], [1, 44, 10, 45, 2], [62, 6, 43, 15, 61], [28, 55, 25, 21, 56], [27, 20, 39, 8, 14],
].map((row) => row.map(BigInt));

const rotl64 = (v, n) => (n === 0n ? v : ((v << n) | (v >> (64n - n))) & M64);

function keccakF(s) {
  const C = new Array(5);
  const B = new Array(25);
  for (let round = 0; round < 24; round++) {
    for (let x = 0; x < 5; x++) C[x] = s[x] ^ s[x + 5] ^ s[x + 10] ^ s[x + 15] ^ s[x + 20];
    for (let x = 0; x < 5; x++) {
      const D = C[(x + 4) % 5] ^ rotl64(C[(x + 1) % 5], 1n);
      for (let y = 0; y < 25; y += 5) s[x + y] ^= D;
    }
    for (let x = 0; x < 5; x++) {
      for (let y = 0; y < 5; y++) B[y + 5 * ((2 * x + 3 * y) % 5)] = rotl64(s[x + 5 * y], KECCAK_ROT[x][y]);
    }
    for (let y = 0; y < 25; y += 5) {
      for (let x = 0; x < 5; x++) s[x + y] = B[x + y] ^ (~B[((x + 1) % 5) + y] & B[((x + 2) % 5) + y]);
    }
    s[0] ^= KECCAK_RC[round];
  }
}

function toBytes(input) {
  if (input instanceof Uint8Array) return input;
  if (typeof input === 'string') return input.startsWith('0x') ? hexToBytes(input) : utf8Bytes(input);
  return Uint8Array.from(input);
}

/** Ethereum keccak256 (original Keccak padding 0x01, not SHA3-256). Returns Uint8Array(32). */
export function keccak256(input) {
  const data = toBytes(input);
  const rate = 136;
  const padLen = Math.ceil((data.length + 1) / rate) * rate;
  const buf = new Uint8Array(padLen);
  buf.set(data);
  buf[data.length] ^= 0x01;
  buf[padLen - 1] ^= 0x80;
  const s = new Array(25).fill(0n);
  for (let off = 0; off < padLen; off += rate) {
    for (let i = 0; i < rate / 8; i++) {
      let lane = 0n;
      for (let b = 7; b >= 0; b--) lane = (lane << 8n) | BigInt(buf[off + i * 8 + b]);
      s[i] ^= lane;
    }
    keccakF(s);
  }
  const out = new Uint8Array(32);
  for (let i = 0; i < 4; i++) {
    for (let b = 0; b < 8; b++) out[i * 8 + b] = Number((s[i] >> BigInt(8 * b)) & 0xffn);
  }
  return out;
}

export const keccakHex = (input) => bytesToHex(keccak256(input));

// ═════════════════════════════ secp256k1 ═════════════════════════════
const P = 0xfffffffffffffffffffffffffffffffffffffffffffffffffffffffefffffc2fn;
const N = 0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141n;
const G = [
  0x79be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798n,
  0x483ada7726a3c4655da4fbfc0e1108a8fd17b448a68554199c47d08ffb10d4b8n,
];

const mod = (a, m = P) => {
  const r = a % m;
  return r >= 0n ? r : r + m;
};

function inv(a, m = P) {
  let lm = 1n;
  let hm = 0n;
  let low = mod(a, m);
  let high = m;
  while (low > 1n) {
    const r = high / low;
    [lm, low, hm, high] = [hm - lm * r, high - low * r, lm, low];
  }
  return mod(lm, m);
}

function modPow(base, exp, m) {
  let result = 1n;
  let b = mod(base, m);
  let e = exp;
  while (e > 0n) {
    if (e & 1n) result = (result * b) % m;
    b = (b * b) % m;
    e >>= 1n;
  }
  return result;
}

function pointDouble(a) {
  if (!a || a[1] === 0n) return null;
  const l = mod(3n * a[0] * a[0] * inv(2n * a[1]));
  const x = mod(l * l - 2n * a[0]);
  return [x, mod(l * (a[0] - x) - a[1])];
}

function pointAdd(a, b) {
  if (!a) return b;
  if (!b) return a;
  if (a[0] === b[0]) return mod(a[1] + b[1]) === 0n ? null : pointDouble(a);
  const l = mod((b[1] - a[1]) * inv(b[0] - a[0]));
  const x = mod(l * l - a[0] - b[0]);
  return [x, mod(l * (a[0] - x) - a[1])];
}

function pointMul(k, point = G) {
  let result = null;
  let addend = point;
  let n = k;
  while (n > 0n) {
    if (n & 1n) result = pointAdd(result, addend);
    addend = pointDouble(addend);
    n >>= 1n;
  }
  return result;
}

const hmac = (key, ...data) => {
  const h = createHmac('sha256', key);
  for (const d of data) h.update(d instanceof Uint8Array ? d : Uint8Array.from(d));
  return new Uint8Array(h.digest());
};

function* rfc6979Nonces(privBytes, hashBytes) {
  const h1 = bigToBytes(mod(bytesToBig(hashBytes), N));
  let V = new Uint8Array(32).fill(1);
  let K = new Uint8Array(32);
  K = hmac(K, V, [0], privBytes, h1);
  V = hmac(K, V);
  K = hmac(K, V, [1], privBytes, h1);
  V = hmac(K, V);
  for (;;) {
    V = hmac(K, V);
    const k = bytesToBig(V);
    if (k >= 1n && k < N) yield k;
    K = hmac(K, V, [0]);
    V = hmac(K, V);
  }
}

function normalizePrivateKey(privateKey) {
  const bytes = typeof privateKey === 'string' ? hexToBytes(privateKey) : privateKey;
  const d = bytesToBig(bytes);
  if (bytes.length !== 32 || d <= 0n || d >= N) throw new RangeError('invalid secp256k1 private key');
  return { bytes, d };
}

export function toChecksumAddress(address) {
  const lower = String(address).toLowerCase().replace(/^0x/, '');
  if (!/^[0-9a-f]{40}$/.test(lower)) throw new TypeError(`invalid address: ${address}`);
  const hash = Buffer.from(keccak256(utf8Bytes(lower))).toString('hex');
  let out = '0x';
  for (let i = 0; i < 40; i++) out += parseInt(hash[i], 16) >= 8 ? lower[i].toUpperCase() : lower[i];
  return out;
}

function publicPointToAddress(point) {
  const hash = keccak256(concatBytes(bigToBytes(point[0]), bigToBytes(point[1])));
  return toChecksumAddress(bytesToHex(hash.slice(12)));
}

export function privateKeyToAddress(privateKey) {
  return publicPointToAddress(pointMul(normalizePrivateKey(privateKey).d));
}

/** Deterministic (RFC 6979) low-s ECDSA over a 32-byte digest. */
export function signDigest(digest, privateKey) {
  const { bytes, d } = normalizePrivateKey(privateKey);
  const hash = toBytes(digest);
  if (hash.length !== 32) throw new RangeError('digest must be 32 bytes');
  const z = bytesToBig(hash);
  for (const k of rfc6979Nonces(bytes, hash)) {
    const R = pointMul(k);
    const r = mod(R[0], N);
    if (r === 0n) continue;
    let s = mod(inv(k, N) * (z + r * d), N);
    if (s === 0n) continue;
    let recovery = (R[1] & 1n ? 1 : 0) | (R[0] >= N ? 2 : 0);
    if (s > N / 2n) {
      s = N - s;
      recovery ^= 1;
    }
    const v = 27 + recovery;
    return {
      r,
      s,
      v,
      recovery,
      signature: bytesToHex(concatBytes(bigToBytes(r), bigToBytes(s), [v])),
    };
  }
  throw new Error('unreachable');
}

/** ecrecover for a 65-byte r‖s‖v signature. Returns a checksummed address. */
export function recoverAddress(digest, signature) {
  const sig = toBytes(signature);
  if (sig.length !== 65) throw new RangeError('signature must be 65 bytes');
  const r = bytesToBig(sig.slice(0, 32));
  const s = bytesToBig(sig.slice(32, 64));
  const recId = sig[64] >= 27 ? sig[64] - 27 : sig[64];
  if (r <= 0n || r >= N || s <= 0n || s >= N || recId > 3) throw new RangeError('invalid signature');
  const x = r + (recId & 2 ? N : 0n);
  const beta = modPow(mod(x * x * x + 7n), (P + 1n) / 4n, P);
  const y = (beta & 1n) === BigInt(recId & 1) ? beta : P - beta;
  const rInv = inv(r, N);
  const z = bytesToBig(toBytes(digest));
  const Q = pointAdd(pointMul(mod(-z * rInv, N)), pointMul(mod(s * rInv, N), [x, y]));
  if (!Q) throw new RangeError('invalid signature');
  return publicPointToAddress(Q);
}

// ═════════════════════════════ ABI ═════════════════════════════
const DYNAMIC_TYPES = new Set(['bytes', 'string']);

function encodeStaticWord(type, value) {
  if (type === 'address') {
    const b = hexToBytes(value);
    if (b.length !== 20) throw new TypeError(`invalid address: ${value}`);
    return concatBytes(new Uint8Array(12), b);
  }
  if (type === 'bytes32') {
    const b = toBytes(value);
    if (b.length !== 32) throw new TypeError('bytes32 must be 32 bytes');
    return b;
  }
  if (type === 'bool') return bigToBytes(value ? 1n : 0n);
  const m = /^(u?)int(\d+)$/.exec(type);
  if (!m) throw new TypeError(`unsupported ABI type ${type}`);
  const bits = BigInt(m[2]);
  const v = BigInt(value);
  if (m[1] === 'u') {
    if (v < 0n || v >= 1n << bits) throw new RangeError(`${type} out of range: ${v}`);
    return bigToBytes(v);
  }
  if (v < -(1n << (bits - 1n)) || v >= 1n << (bits - 1n)) throw new RangeError(`${type} out of range: ${v}`);
  return bigToBytes(BigInt.asUintN(256, v));
}

/** abi.encode for static types plus top-level `bytes` / `string`. */
export function abiEncode(types, values) {
  const heads = [];
  const tails = [];
  let tailOffset = 32 * types.length;
  types.forEach((type, i) => {
    if (DYNAMIC_TYPES.has(type)) {
      const data = type === 'string' ? utf8Bytes(values[i]) : toBytes(values[i]);
      const padded = new Uint8Array(Math.ceil(data.length / 32) * 32);
      padded.set(data);
      const tail = concatBytes(bigToBytes(data.length), padded);
      heads.push(bigToBytes(tailOffset));
      tails.push(tail);
      tailOffset += tail.length;
    } else {
      heads.push(encodeStaticWord(type, values[i]));
    }
  });
  return concatBytes(...heads, ...tails);
}

export function functionSelector(signature) {
  return keccak256(utf8Bytes(signature)).slice(0, 4);
}

export function encodeFunctionCall(signature, types, values) {
  return bytesToHex(concatBytes(functionSelector(signature), abiEncode(types, values)));
}

// ═════════════════════════════ EIP-712 (mirrors SaiyavetRelics.sol) ═════════════════════════════
export const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000';
export const EIP712_NAME = 'SaiyavetRelics';
export const EIP712_VERSION = '1';
export const MINT_TYPE = 'MintRelic(address player,uint8 relicType,bytes32 runId,uint64 deadline)';
export const TRIAL_TYPE =
  'InscribeTrial(address player,uint8 path,uint8 bossId,uint16 sealMask,bytes32 chantHash,uint32 durationMs,bytes32 runId,uint64 deadline)';
const DOMAIN_TYPE = 'EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)';

export const MINT_FN = 'mintRelicWithAttestation(address,uint8,bytes32,uint64,bytes)';
export const TRIAL_FN = 'inscribeTrial(address,uint8,uint8,uint16,bytes32,uint32,bytes32,uint64,bytes)';

export function domainSeparator({ chainId, verifyingContract }) {
  return keccak256(
    abiEncode(
      ['bytes32', 'bytes32', 'bytes32', 'uint256', 'address'],
      [keccak256(utf8Bytes(DOMAIN_TYPE)), keccak256(utf8Bytes(EIP712_NAME)), keccak256(utf8Bytes(EIP712_VERSION)), chainId, verifyingContract],
    ),
  );
}

function typedDataDigest(domain, structHash) {
  return keccak256(concatBytes([0x19, 0x01], domainSeparator(domain), structHash));
}

export function mintDigest(domain, { player, relicType, runId, deadline }) {
  const structHash = keccak256(
    abiEncode(
      ['bytes32', 'address', 'uint8', 'bytes32', 'uint64'],
      [keccak256(utf8Bytes(MINT_TYPE)), player, relicType, runId, deadline],
    ),
  );
  return typedDataDigest(domain, structHash);
}

export function trialDigest(domain, t) {
  const structHash = keccak256(
    abiEncode(
      ['bytes32', 'address', 'uint8', 'uint8', 'uint16', 'bytes32', 'uint32', 'bytes32', 'uint64'],
      [keccak256(utf8Bytes(TRIAL_TYPE)), t.player, t.path, t.bossId, t.sealMask, t.chantHash, t.durationMs, t.runId, t.deadline],
    ),
  );
  return typedDataDigest(domain, structHash);
}

/** Mirror of SaiyavetRelics.computeSeed. */
export function computeSeed({ chainId, verifyingContract }, t) {
  return keccakHex(
    abiEncode(
      ['uint256', 'address', 'address', 'uint8', 'uint8', 'uint16', 'bytes32', 'uint32', 'bytes32'],
      [chainId, verifyingContract, t.player, t.path, t.bossId, t.sealMask, t.chantHash, t.durationMs, t.runId],
    ),
  );
}

// ═════════════════════════════ Yantra mirror (byte-identical to renderYantraSVG) ═════════════════════════════
const RING_X = hexToBytes('F0ECE0CDB49778593C231004000410233C597897B4CDE0EC');
const PATH_COLORS = ['#A78BFA', '#F43F5E', '#FBBF24', '#22D3EE'];
const PETALS = [4, 6, 8, 12];
const ringX = (k) => 80 + RING_X[k % 24];
const ringY = (k) => 80 + RING_X[(k + 18) % 24];

export function yantraParamsFromSeed(seed, path) {
  const b = toBytes(seed);
  const petals = PETALS[b[1] % 4];
  const offset = b[2] % 24;
  return {
    path: Number(path),
    color: PATH_COLORS[Number(path) % 4],
    rings: 2 + (b[0] % 3),
    petals,
    rotationIndex: offset,
    rotationDeg: offset * 15,
    dotRadius: 3 + (b[3] % 5),
    coreRadius: 12 + (b[4] % 20),
    dash: 4 + (b[5] % 12),
    step: 24 / petals,
  };
}

export function renderYantraSVG(seed, path) {
  const p = yantraParamsFromSeed(seed, path);
  const poly = (offset) => {
    const pts = [];
    for (let i = 0; i < p.petals; i++) {
      const k = (offset + i * p.step) % 24;
      pts.push(`${ringX(k)},${ringY(k)}`);
    }
    return pts.join(' ');
  };
  let spokes = '';
  let dots = '';
  for (let i = 0; i < p.petals; i++) {
    const k = (p.rotationIndex + i * p.step) % 24;
    spokes += `M200 200L${ringX(k)} ${ringY(k)}`;
    dots += `<circle cx="${ringX(k)}" cy="${ringY(k)}" r="${p.dotRadius}"/>`;
  }
  let rings = '';
  for (let i = 0; i < p.rings; i++) rings += `<circle cx="200" cy="200" r="${150 - i * 18}"/>`;
  return (
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400" width="400" height="400">' +
    '<rect width="400" height="400" fill="#0F0F23"/>' +
    `<g fill="none" stroke="${p.color}" stroke-width="2" stroke-linejoin="round">` +
    '<rect x="24" y="24" width="352" height="352"/>' +
    `<rect x="40" y="40" width="320" height="320" stroke-dasharray="${p.dash} 6"/>` +
    rings +
    `<polygon points="${poly(p.rotationIndex)}"/>` +
    `<polygon points="${poly(p.rotationIndex + Math.floor(p.step / 2))}" opacity="0.6"/>` +
    `<path d="${spokes}"/></g><g fill="${p.color}">` +
    dots +
    `<circle cx="200" cy="200" r="${p.coreRadius}"/></g></svg>`
  );
}

// ═════════════════════════════ RLP + EIP-155 legacy transactions ═════════════════════════════
function rlpLength(len, offset) {
  if (len < 56) return Uint8Array.from([offset + len]);
  const lb = bigToMinimalBytes(BigInt(len));
  return concatBytes([offset + 55 + lb.length], lb);
}

export function rlpEncode(item) {
  if (Array.isArray(item)) {
    const payload = concatBytes(...item.map(rlpEncode));
    return concatBytes(rlpLength(payload.length, 0xc0), payload);
  }
  const b = typeof item === 'bigint' || typeof item === 'number' ? bigToMinimalBytes(item) : toBytes(item ?? new Uint8Array());
  if (b.length === 1 && b[0] < 0x80) return b;
  return concatBytes(rlpLength(b.length, 0x80), b);
}

/** Sign a legacy (type-0) EIP-155 transaction. `to` = null for contract creation. */
export function signLegacyTransaction(tx, privateKey) {
  const chainId = BigInt(tx.chainId);
  const fields = [
    BigInt(tx.nonce),
    BigInt(tx.gasPrice),
    BigInt(tx.gasLimit),
    tx.to ? hexToBytes(tx.to) : new Uint8Array(),
    BigInt(tx.value ?? 0),
    tx.data ? hexToBytes(tx.data) : new Uint8Array(),
  ];
  const sig = signDigest(keccak256(rlpEncode([...fields, chainId, 0n, 0n])), privateKey);
  const raw = rlpEncode([...fields, chainId * 2n + 35n + BigInt(sig.recovery), sig.r, sig.s]);
  return { rawTransaction: bytesToHex(raw), hash: keccakHex(raw) };
}

/** Address of a contract created by `sender` at `nonce` (CREATE). */
export function contractAddressFrom(sender, nonce) {
  return toChecksumAddress(bytesToHex(keccak256(rlpEncode([hexToBytes(sender), BigInt(nonce)])).slice(12)));
}

// ═════════════════════════════ JSON-RPC ═════════════════════════════
let rpcId = 1;
export async function rpcCall(rpcUrl, method, params = [], { fetchImpl = globalThis.fetch, timeoutMs = 8000 } = {}) {
  const res = await fetchImpl(rpcUrl, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: rpcId++, method, params }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`RPC ${method} HTTP ${res.status}`);
  const json = await res.json();
  if (json.error) throw new Error(`RPC ${method}: ${json.error.message ?? JSON.stringify(json.error)}`);
  return json.result;
}

// ═════════════════════════════ Game catalog ═════════════════════════════
const ZERO_STATS = Object.freeze({
  dmgBps: 0, critBps: 0, defBps: 0, mpBonus: 0, shadowReductionBps: 0,
  voiceThresholdDeltaBps: 0, mudraThresholdDeltaBps: 0, atkBps: 0, summonBps: 0,
});
export const STAT_KEYS = Object.freeze(Object.keys(ZERO_STATS));

/** Fixed per relicType. Values match SaiyavetRelics.sol; there is no randomness. */
export const RELIC_CATALOG = Object.freeze([
  {
    id: 'meed-mor', relicType: 0, nameTh: 'มีดหมออาคม', nameEn: 'Sorcerer’s Blade', tabaCost: 120,
    image: '/assets/art/relic-meed-mor.png',
    descriptionTh: 'มีดคู่กายผู้ถือวิชา คมอาคมเพิ่มแรงโจมตีและโอกาสคริติคอล',
    stats: { ...ZERO_STATS, dmgBps: 2500, critBps: 1500 },
  },
  {
    id: 'takrud', relicType: 1, nameTh: 'ตะกรุดมหาอุด', nameEn: 'Maha-Ut Scroll Charm', tabaCost: 100,
    image: '/assets/art/relic-takrud.png',
    descriptionTh: 'ม้วนแผ่นโลหะจารลายเรขา กันเงามืดและเพิ่มพลังเวท',
    stats: { ...ZERO_STATS, defBps: 3000, mpBonus: 25, shadowReductionBps: 3000 },
  },
  {
    id: 'luk-sakod', relicType: 2, nameTh: 'ลูกสะกดจิตนิ่ง', nameEn: 'Stillness Bead', tabaCost: 150,
    image: '/assets/art/relic-luk-sakod.png',
    descriptionTh: 'ลูกกลมเงาวาวที่ช่วยให้ร่ายเสียงและมุทราติดง่ายขึ้น',
    stats: { ...ZERO_STATS, voiceThresholdDeltaBps: -1000, mudraThresholdDeltaBps: -800 },
  },
  {
    id: 'khiao-suea', relicType: 3, nameTh: 'เขี้ยวเสือสมิง', nameEn: 'Saming Tiger Fang', tabaCost: 180,
    image: '/assets/art/relic-khiao-suea.png',
    descriptionTh: 'เขี้ยวแกะสลักแห่งวิญญาณพยัคฆ์ เสริมพลังโจมตีและการอัญเชิญ',
    stats: { ...ZERO_STATS, atkBps: 2000, critBps: 2000, summonBps: 3000 },
  },
]);

/**
 * On-chain `path` (uint8 0-3). Ids follow the frontend schools (public/game engine PATHS: white/dark/hybrid).
 * The older casting-discipline names are accepted as aliases.
 */
export const PATHS = Object.freeze([
  { index: 0, id: 'white', nameTh: 'สายขาว', aliases: ['white', 'สายขาว', 'voice', 'vacha', 'chant'] },
  { index: 1, id: 'dark', nameTh: 'สายดำ', aliases: ['dark', 'black', 'สายดำ', 'mudra', 'hand', 'seal'] },
  { index: 2, id: 'hybrid', nameTh: 'สายผสม', aliases: ['hybrid', 'mixed', 'สายผสม', 'summon', 'spirit'] },
  { index: 3, id: 'wanderer', nameTh: 'สายพเนจร', aliases: ['wanderer', 'balanced', 'neutral', 'สายพเนจร'] },
]);

export const STARTER_TABA = 200;

export function sumRelicStats(relicTypes) {
  const total = { ...ZERO_STATS };
  for (const type of new Set(relicTypes)) {
    const relic = RELIC_CATALOG[type];
    if (!relic) continue;
    for (const key of STAT_KEYS) total[key] += relic.stats[key];
  }
  return total;
}

export function normalizePath(value) {
  if (value === undefined || value === null || value === '') return 0;
  if (typeof value === 'number' || /^\d+$/.test(String(value))) {
    const n = Number(value);
    if (!Number.isInteger(n) || n < 0 || n > 3) throw new ServiceError(400, 'INVALID_PATH', 'path must be 0-3');
    return n;
  }
  const v = String(value).trim().toLowerCase();
  const found = PATHS.find((p) => p.aliases.includes(v));
  if (!found) throw new ServiceError(400, 'INVALID_PATH', `unknown path "${String(value).slice(0, 24)}"`);
  return found.index;
}

// ═════════════════════════════ Errors / validation ═════════════════════════════
export class ServiceError extends Error {
  constructor(status, code, message, extra = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.extra = extra;
  }
}

const WALLET_RE = /^0x[0-9a-fA-F]{40}$/;
const RUN_ID_RE = /^[A-Za-z0-9:_.\-]{1,128}$/;
const HEX32_RE = /^0x[0-9a-fA-F]{64}$/;

/** Any field that hints at money is refused: SAIYAVET never charges KUB/USDT/THB. */
export const PAYMENT_FIELDS = Object.freeze([
  'value', 'price', 'priceWei', 'payment', 'paymentAmount', 'pay', 'kub', 'kubAmount', 'amountKub',
  'tkub', 'usdt', 'thb', 'fiat', 'msgValue', 'wei', 'gwei', 'currency', 'fee', 'tip', 'cost', 'amount',
]);

export function rejectPaymentFields(body) {
  for (const key of PAYMENT_FIELDS) {
    if (!(key in body)) continue;
    const v = body[key];
    if (v === 0 || v === '0' || v === null || v === undefined || v === false || v === '') continue;
    throw new ServiceError(
      400,
      'PAYMENT_NOT_ALLOWED',
      `"${key}" is not accepted: SAIYAVET is free to play. Relics are unlocked only with earned Taba points, and the player pays 0 KUB.`,
    );
  }
}

function requireWallet(value, fallback) {
  const wallet = value ?? fallback;
  if (typeof wallet !== 'string' || !WALLET_RE.test(wallet)) {
    throw new ServiceError(400, 'INVALID_WALLET', 'wallet must be a 0x-prefixed 20-byte address');
  }
  return toChecksumAddress(wallet);
}

function requireRunId(value) {
  const runId = typeof value === 'number' ? String(value) : value;
  if (typeof runId !== 'string' || !(RUN_ID_RE.test(runId) || HEX32_RE.test(runId))) {
    throw new ServiceError(400, 'INVALID_RUN_ID', 'runId must be 1-128 chars of [A-Za-z0-9:_.-]');
  }
  return runId;
}

function requireInt(value, name, min, max, fallback) {
  const v = value === undefined || value === null || value === '' ? fallback : Number(value);
  if (!Number.isInteger(v) || v < min || v > max) {
    throw new ServiceError(400, 'INVALID_FIELD', `${name} must be an integer in [${min}, ${max}]`);
  }
  return v;
}

function findRelic(body) {
  const key = body.relicId ?? body.relicType ?? body.relic;
  const relic =
    RELIC_CATALOG.find((r) => r.id === key) ??
    (Number.isInteger(Number(key)) && key !== '' && key !== null ? RELIC_CATALOG[Number(key)] : undefined);
  if (!relic) throw new ServiceError(400, 'UNKNOWN_RELIC', `relicId must be one of ${RELIC_CATALOG.map((r) => r.id).join(', ')}`);
  return relic;
}

/** Server-side bytes32 run id, namespaced per action so a battle runId can be used for both mint and inscribe. */
export function onChainRunId(kind, runId) {
  return keccakHex(utf8Bytes(`saiyavet:${kind}:${runId}`));
}

export function popcount16(mask) {
  let n = 0;
  for (let m = mask; m; m &= m - 1) n++;
  return n;
}

/** Deterministic Taba reward for a finished trial (no randomness). */
export function tabaRewardForTrial({ bossId, sealMask, durationMs }) {
  const seals = popcount16(sealMask);
  const bossBonus = Math.min(bossId, 4) * 5;
  const swiftBonus = durationMs > 0 && durationMs <= 90_000 ? 10 : 0;
  return Math.min(80, 20 + seals * 4 + bossBonus + swiftBonus);
}

// ═════════════════════════════ Config ═════════════════════════════
/** Publicly known dev-only key. Used only in local-sim mode when ATTESTOR_PRIVATE_KEY is unset. */
export const DEV_ATTESTOR_KEY = keccakHex(utf8Bytes('saiyavet-local-dev-attestor-do-not-use-on-mainnet'));

export function loadDeployConfig(path = DEPLOY_CONFIG_PATH) {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return { networks: {} };
  }
}

function resolveRuntimeConfig(env, deployConfig) {
  const testnet = deployConfig.networks?.testnet ?? {};
  const contractAddressRaw = env.SAIYAVET_CONTRACT_ADDRESS || testnet.contractAddress || null;
  const contractAddress = contractAddressRaw && WALLET_RE.test(contractAddressRaw) ? toChecksumAddress(contractAddressRaw) : null;
  const relayerKey = env.RELAYER_PRIVATE_KEY || env.DEPLOYER_PRIVATE_KEY || null;
  const attestorKey = env.ATTESTOR_PRIVATE_KEY || relayerKey || DEV_ATTESTOR_KEY;
  const wantsSim = env.SAIYAVET_MODE === 'local-sim';
  const mode = !wantsSim && contractAddress && relayerKey ? 'testnet' : 'local-sim';
  return {
    mode,
    chainId: Number(env.SAIYAVET_CHAIN_ID || testnet.chainId || 25925),
    rpcUrl: env.SAIYAVET_RPC_URL || testnet.rpcUrl || 'https://rpc-testnet.bitkubchain.io',
    explorerUrl: (env.SAIYAVET_EXPLORER_URL || testnet.explorerUrl || 'https://testnet.kubscan.com').replace(/\/$/, ''),
    currency: testnet.currency || 'tKUB',
    contractAddress,
    defaultPlayerWallet: deployConfig.defaultPlayerWallet || '0xF9aeDa8DD4E7ff4F1Ef1312920050DC2f50Ee387',
    relayerKey: mode === 'testnet' ? relayerKey : null,
    attestorKey,
    attestorIsDevKey: attestorKey === DEV_ATTESTOR_KEY,
    starterTaba: Number(env.SAIYAVET_STARTER_TABA) >= 160 ? Number(env.SAIYAVET_STARTER_TABA) : STARTER_TABA,
  };
}

// ═════════════════════════════ Service ═════════════════════════════
/**
 * @param {object} [options]
 * @param {Record<string,string|undefined>} [options.env]
 * @param {typeof fetch} [options.fetchImpl]  used for Tencent / ElevenLabs / RPC (mockable in tests)
 * @param {() => number} [options.now]        ms clock (mockable)
 * @param {object} [options.deployConfig]
 * @param {string} [options.stateFile]        optional JSON persistence path
 */
export function createSaiyavetService(options = {}) {
  const env = options.env ?? process.env;
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const now = options.now ?? Date.now;
  const cfg = resolveRuntimeConfig(env, options.deployConfig ?? loadDeployConfig());
  const attestorAddress = privateKeyToAddress(cfg.attestorKey);
  const relayerAddress = cfg.relayerKey ? privateKeyToAddress(cfg.relayerKey) : null;
  const domain = { chainId: cfg.chainId, verifyingContract: cfg.contractAddress ?? ZERO_ADDRESS };
  const ai = options.ai ?? createAiSponsors({ env, fetchImpl });
  const stateFile = options.stateFile ?? env.SAIYAVET_STATE_FILE ?? null;

  const state = loadState(stateFile);
  let relayQueue = Promise.resolve();

  function persist() {
    if (!stateFile) return;
    try {
      mkdirSync(dirname(stateFile), { recursive: true });
      writeFileSync(stateFile, JSON.stringify(state, null, 2));
    } catch (err) {
      console.warn('[saiyavet] could not persist state:', err.message);
    }
  }

  function player(wallet) {
    const key = wallet.toLowerCase();
    if (!state.players[key]) {
      state.players[key] = { wallet, tabaBalance: cfg.starterTaba, relics: [], inscriptions: [] };
    }
    return state.players[key];
  }

  function claimRun(key) {
    if (state.consumedRuns[key]) {
      throw new ServiceError(409, 'RUN_ALREADY_CONSUMED', 'This runId was already used. Each attestation can be submitted only once.');
    }
    state.consumedRuns[key] = 'pending';
  }

  function ownedView(p) {
    return p.relics.map((r) => {
      const c = RELIC_CATALOG[r.relicType];
      return {
        tokenId: r.tokenId, relicId: c.id, relicType: c.relicType, nameTh: c.nameTh, nameEn: c.nameEn,
        image: c.image, stats: { ...c.stats }, soulbound: true, equipped: true,
        txHash: r.txHash, mintedAt: r.mintedAt,
      };
    });
  }

  function explorerFor(txHash, wallet, relayed) {
    return relayed ? `${cfg.explorerUrl}/tx/${txHash}` : `${cfg.explorerUrl}/address/${wallet}`;
  }

  /** Relayer: the server pays gas, so the player never needs KUB. */
  async function relay(data) {
    const run = async () => {
      const rpc = (m, p) => rpcCall(cfg.rpcUrl, m, p, { fetchImpl, timeoutMs: 8000 });
      const [nonce, gasPrice] = await Promise.all([rpc('eth_getTransactionCount', [relayerAddress, 'pending']), rpc('eth_gasPrice')]);
      const gasEstimate = await rpc('eth_estimateGas', [{ from: relayerAddress, to: cfg.contractAddress, data, value: '0x0' }]);
      const gasLimit = (BigInt(gasEstimate) * 12n) / 10n + 10_000n;
      const { rawTransaction, hash } = signLegacyTransaction(
        { nonce, gasPrice, gasLimit, to: cfg.contractAddress, value: 0n, data, chainId: cfg.chainId },
        cfg.relayerKey,
      );
      const sent = await rpc('eth_sendRawTransaction', [rawTransaction]);
      return sent || hash;
    };
    const result = relayQueue.then(run, run);
    relayQueue = result.catch(() => {});
    return result;
  }

  async function submit(kind, callData, fallbackHash) {
    if (cfg.mode !== 'testnet') return { txHash: fallbackHash, chainStatus: 'simulated', simulated: true };
    try {
      const txHash = await relay(callData);
      return { txHash, chainStatus: 'relayed', simulated: false };
    } catch (err) {
      console.warn(`[saiyavet] relay ${kind} failed, recording simulated attestation:`, err.message);
      return { txHash: fallbackHash, chainStatus: 'relay-failed-simulated', simulated: true, relayError: String(err.message).slice(0, 200) };
    }
  }

  return {
    runtime: cfg,
    attestorAddress,
    relayerAddress,
    ai,

    getConfig() {
      return {
        ok: true,
        name: 'ไสยเวทย์ (SAIYAVET)',
        chainId: cfg.chainId,
        rpcUrl: cfg.rpcUrl,
        explorerUrl: cfg.explorerUrl,
        currency: cfg.currency,
        contractAddress: cfg.contractAddress,
        mode: cfg.mode,
        defaultPlayerWallet: cfg.defaultPlayerWallet,
        attestor: attestorAddress,
        relayer: relayerAddress,
        eip712: { name: EIP712_NAME, version: EIP712_VERSION, chainId: cfg.chainId, verifyingContract: domain.verifyingContract },
        economy: {
          currency: 'Taba',
          currencyTh: 'แต้มตบะ',
          starterTaba: cfg.starterTaba,
          kubCostToPlayer: '0',
          gasSponsored: true,
          payments: false,
          randomRewards: false,
        },
        sponsors: {
          kubChain: true,
          tencentConfigured: ai.tencentConfigured,
          elevenLabsConfigured: ai.elevenLabsConfigured,
        },
      };
    },

    getRelics(query = {}) {
      const wallet = requireWallet(query.wallet || undefined, cfg.defaultPlayerWallet);
      const p = player(wallet);
      const owned = new Set(p.relics.map((r) => r.relicType));
      return {
        ok: true,
        wallet,
        tabaBalance: p.tabaBalance,
        ownedRelics: ownedView(p),
        onChainStats: sumRelicStats([...owned]),
        relicsCatalog: RELIC_CATALOG.map((r) => ({
          ...r, stats: { ...r.stats }, owned: owned.has(r.relicType), affordable: p.tabaBalance >= r.tabaCost, kubCost: '0',
        })),
        inscriptions: p.inscriptions.slice(-10),
      };
    },

    async mintRelic(body = {}) {
      rejectPaymentFields(body);
      const wallet = requireWallet(body.wallet || undefined, cfg.defaultPlayerWallet);
      const relic = findRelic(body);
      const runId = requireRunId(body.runId);
      if (body.tabaSpent !== undefined && Number(body.tabaSpent) !== relic.tabaCost) {
        throw new ServiceError(400, 'TABA_MISMATCH', `${relic.nameTh} costs exactly ${relic.tabaCost} Taba`, { tabaCost: relic.tabaCost });
      }
      const runKey = `mint:${runId}`;
      const p = player(wallet);
      if (state.consumedRuns[runKey]) {
        throw new ServiceError(409, 'RUN_ALREADY_CONSUMED', 'This runId was already used. Each attestation can be submitted only once.');
      }
      if (p.relics.some((r) => r.relicType === relic.relicType)) {
        throw new ServiceError(409, 'RELIC_ALREADY_OWNED', `${relic.nameTh} is already bound to this wallet`);
      }
      if (p.tabaBalance < relic.tabaCost) {
        throw new ServiceError(422, 'INSUFFICIENT_TABA', `Need ${relic.tabaCost} Taba, have ${p.tabaBalance}. Earn more by finishing trials.`, {
          tabaBalance: p.tabaBalance, tabaCost: relic.tabaCost,
        });
      }
      // Reserve synchronously (runId, Taba, relic slot) so concurrent requests cannot double-spend.
      claimRun(runKey);
      p.tabaBalance -= relic.tabaCost;
      const record = { tokenId: state.nextTokenId++, relicType: relic.relicType, runId, txHash: null, mintedAt: new Date(now()).toISOString() };
      p.relics.push(record);
      try {
        const runId32 = onChainRunId('mint', runId);
        const deadline = Math.floor(now() / 1000) + 3600;
        const message = { player: wallet, relicType: relic.relicType, runId: runId32, deadline };
        const digest = mintDigest(domain, message);
        const { signature } = signDigest(digest, cfg.attestorKey);
        const callData = encodeFunctionCall(MINT_FN, ['address', 'uint8', 'bytes32', 'uint64', 'bytes'], [wallet, relic.relicType, runId32, deadline, signature]);
        const chain = await submit('mint', callData, keccakHex(concatBytes(digest, hexToBytes(signature))));

        const tokenId = record.tokenId;
        record.txHash = chain.txHash;
        state.consumedRuns[runKey] = chain.txHash;
        persist();

        return {
          ok: true,
          tokenId,
          relicId: relic.id,
          relicType: relic.relicType,
          nameTh: relic.nameTh,
          tabaSpent: relic.tabaCost,
          tabaBalance: p.tabaBalance,
          kubCost: '0',
          gasSponsored: true,
          ownedRelics: ownedView(p),
          txHash: chain.txHash,
          explorerUrl: explorerFor(chain.txHash, wallet, !chain.simulated),
          chainStatus: chain.chainStatus,
          simulated: chain.simulated,
          ...(chain.relayError ? { relayError: chain.relayError } : {}),
          mode: cfg.mode,
          onChainStats: sumRelicStats(p.relics.map((r) => r.relicType)),
          attestationSignature: signature,
          attestation: {
            primaryType: 'MintRelic', domain: { name: EIP712_NAME, version: EIP712_VERSION, ...domain },
            message, digest: bytesToHex(digest), signer: attestorAddress, devKey: cfg.attestorIsDevKey,
          },
        };
      } catch (err) {
        delete state.consumedRuns[runKey];
        p.tabaBalance += relic.tabaCost;
        p.relics = p.relics.filter((r) => r !== record);
        throw err;
      }
    },

    async inscribe(body = {}) {
      rejectPaymentFields(body);
      const wallet = requireWallet(body.wallet || undefined, cfg.defaultPlayerWallet);
      const path = normalizePath(body.path);
      const bossId = requireInt(body.bossId, 'bossId', 0, 255, 0);
      const sealMask = requireInt(body.sealMask, 'sealMask', 0, 0xffff, 0);
      const durationMs = requireInt(
        body.durationMs === undefined ? undefined : Math.round(Number(body.durationMs)), 'durationMs', 0, 0xffffffff, 0,
      );
      const runId = requireRunId(body.runId);

      let chantHash;
      if (typeof body.chantHash === 'string' && HEX32_RE.test(body.chantHash)) {
        chantHash = body.chantHash.toLowerCase();
      } else {
        const chantText = String(body.chantHash ?? body.chant ?? '').slice(0, 500);
        const verdict = checkText(chantText);
        if (!verdict.safe) {
          throw new ServiceError(422, 'SAFETY_BLOCKED', 'Chant text contains blocked third-party IP or cultural/religious terms.', {
            categories: [...new Set(verdict.hits.map((h) => h.category))],
          });
        }
        chantHash = keccakHex(utf8Bytes(chantText));
      }

      const runKey = `inscribe:${runId}`;
      claimRun(runKey);
      try {
        const p = player(wallet);
        const runId32 = onChainRunId('inscribe', runId);
        const deadline = Math.floor(now() / 1000) + 3600;
        const trial = { player: wallet, path, bossId, sealMask, chantHash, durationMs, runId: runId32, deadline };
        const seed = computeSeed(domain, trial);
        const yantraParams = { ...yantraParamsFromSeed(seed, path), svg: renderYantraSVG(seed, path) };
        const lore = await ai.trialLore({ path, pathNameTh: PATHS[path].nameTh, bossId, sealMask, durationMs, seed, seals: popcount16(sealMask) });

        const digest = trialDigest(domain, trial);
        const { signature } = signDigest(digest, cfg.attestorKey);
        const callData = encodeFunctionCall(
          TRIAL_FN,
          ['address', 'uint8', 'uint8', 'uint16', 'bytes32', 'uint32', 'bytes32', 'uint64', 'bytes'],
          [wallet, path, bossId, sealMask, chantHash, durationMs, runId32, deadline, signature],
        );
        const chain = await submit('inscribe', callData, keccakHex(concatBytes(digest, hexToBytes(signature))));

        const tabaEarned = tabaRewardForTrial({ bossId, sealMask, durationMs });
        p.tabaBalance += tabaEarned;
        const inscriptionId = state.nextInscriptionId++;
        p.inscriptions.push({ inscriptionId, seed, path, bossId, sealMask, durationMs, titleTh: lore.titleTh, txHash: chain.txHash, at: new Date(now()).toISOString() });
        state.consumedRuns[runKey] = chain.txHash;
        persist();

        return {
          ok: true,
          inscriptionId,
          seed,
          path,
          pathId: PATHS[path].id,
          titleTh: lore.titleTh,
          loreTh: lore.loreTh,
          loreProvider: lore.provider,
          safetyFiltered: lore.blocked,
          tabaEarned,
          tabaBalance: p.tabaBalance,
          kubCost: '0',
          txHash: chain.txHash,
          explorerUrl: explorerFor(chain.txHash, wallet, !chain.simulated),
          chainStatus: chain.chainStatus,
          simulated: chain.simulated,
          ...(chain.relayError ? { relayError: chain.relayError } : {}),
          mode: cfg.mode,
          yantraParams,
          attestationSignature: signature,
          attestation: {
            primaryType: 'InscribeTrial', domain: { name: EIP712_NAME, version: EIP712_VERSION, ...domain },
            message: trial, digest: bytesToHex(digest), signer: attestorAddress, devKey: cfg.attestorIsDevKey,
          },
        };
      } catch (err) {
        delete state.consumedRuns[runKey];
        throw err;
      }
    },

    async bossDirector(body = {}) {
      return ai.bossDirector({ ...body, path: normalizePathLenient(body.path) });
    },

    async tts(body = {}) {
      return ai.tts(body);
    },

    yantra(seed, path) {
      if (!HEX32_RE.test(String(seed))) throw new ServiceError(400, 'INVALID_SEED', 'seed must be bytes32 hex');
      const p = normalizePath(path);
      return renderYantraSVG(seed, p);
    },
  };
}

function normalizePathLenient(value) {
  try {
    return normalizePath(value);
  } catch {
    return 3;
  }
}

function loadState(stateFile) {
  const fresh = { version: 1, nextTokenId: 1, nextInscriptionId: 1, players: {}, consumedRuns: {} };
  if (!stateFile || !existsSync(stateFile)) return fresh;
  try {
    const parsed = JSON.parse(readFileSync(stateFile, 'utf8'));
    for (const [k, v] of Object.entries(parsed.consumedRuns ?? {})) if (v === 'pending') delete parsed.consumedRuns[k];
    return { ...fresh, ...parsed };
  } catch {
    return fresh;
  }
}
