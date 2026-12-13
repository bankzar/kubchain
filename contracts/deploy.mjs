#!/usr/bin/env node
// ไสยเวทย์ (SAIYAVET) — zero-dependency deploy / status tool for SaiyavetRelics.
//
//   node contracts/deploy.mjs                       # status / dry-run on KUB Testnet (read-only)
//   node contracts/deploy.mjs --network local       # status against Anvil/Hardhat at 127.0.0.1:8545
//   node contracts/deploy.mjs --compile             # build contracts/build/SaiyavetRelics.json (needs `npm i --no-save solc@0.8.28`)
//   node contracts/deploy.mjs --deploy              # sign + broadcast deployment (needs DEPLOYER_PRIVATE_KEY + tKUB)
//
// Env:
//   DEPLOYER_PRIVATE_KEY   0x… key that pays deployment gas (on --network local, defaults to Anvil account #0)
//   ATTESTOR_PRIVATE_KEY   0x… key the game server signs attestations with (default: deployer)
//   RELAYER_PRIVATE_KEY    0x… key the game server relays txs with, paying the gas (default: deployer)
//   SAIYAVET_RPC_URL       override the RPC URL of the chosen network
//   SAIYAVET_DEPLOY_CONFIG alternate deploy-config.json path (default: contracts/deploy-config.json)
//
// No step ever charges a player. The contract has no payable functions.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  abiEncode, bytesToHex, encodeFunctionCall, keccakHex, mintDigest, MINT_FN, onChainRunId,
  privateKeyToAddress, rpcCall, signDigest, signLegacyTransaction, toChecksumAddress, utf8Bytes,
} from '../server/saiyavet-service.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..');
const CONFIG_PATH = resolve(process.env.SAIYAVET_DEPLOY_CONFIG || resolve(HERE, 'deploy-config.json'));
const ANVIL_KEY_0 = '0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80';

function parseArgs(argv) {
  const args = { network: null, deploy: false, compile: false, artifact: null, yes: false, help: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--network' || a === '-n') args.network = argv[++i];
    else if (a.startsWith('--network=')) args.network = a.split('=')[1];
    else if (a === '--deploy') args.deploy = true;
    else if (a === '--compile') args.compile = true;
    else if (a === '--artifact') args.artifact = argv[++i];
    else if (a === '--status' || a === '--dry-run') args.deploy = false;
    else if (a === '--yes' || a === '-y') args.yes = true;
    else if (a === '--help' || a === '-h') args.help = true;
  }
  return args;
}

const log = (...m) => console.log(...m);
const fmtEth = (wei, unit) => `${(Number(BigInt(wei) / 10n ** 12n) / 1e6).toFixed(6)} ${unit}`;

function loadConfig() {
  return JSON.parse(readFileSync(CONFIG_PATH, 'utf8'));
}

function saveConfig(cfg) {
  writeFileSync(CONFIG_PATH, `${JSON.stringify(cfg, null, 2)}\n`);
}

// ─────────────── tiny ABI decoding for eth_call results ───────────────
const word = (hex, i) => hex.slice(2 + i * 64, 2 + (i + 1) * 64);
const decodeAddress = (hex) => toChecksumAddress(`0x${word(hex, 0).slice(24)}`);
const decodeUint = (hex) => BigInt(`0x${word(hex, 0) || '0'}`);
const decodeBool = (hex) => decodeUint(hex) === 1n;
function decodeString(hex) {
  const offset = Number(BigInt(`0x${word(hex, 0)}`)) / 32;
  const len = Number(BigInt(`0x${word(hex, offset)}`));
  return Buffer.from(hex.slice(2 + (offset + 1) * 64, 2 + (offset + 1) * 64 + len * 2), 'hex').toString('utf8');
}
const selectorCall = (sig, types = [], values = []) => encodeFunctionCall(sig, types, values);

// ─────────────── artifact / compile ───────────────
function artifactPath(cfg, override) {
  return resolve(ROOT, override || cfg.artifact || 'contracts/build/SaiyavetRelics.json');
}

/** Accepts our artifact, Foundry (`bytecode.object`) and Hardhat/Remix (`bytecode` string) formats. */
function loadArtifact(path) {
  if (!existsSync(path)) return null;
  const json = JSON.parse(readFileSync(path, 'utf8'));
  let bytecode = typeof json.bytecode === 'string' ? json.bytecode : json.bytecode?.object ?? json.data?.bytecode?.object;
  if (!bytecode) return null;
  if (!bytecode.startsWith('0x')) bytecode = `0x${bytecode}`;
  return { bytecode, abi: json.abi ?? [], path };
}

async function compile(cfg) {
  let solc;
  try {
    solc = (await import('solc')).default;
  } catch {
    log('✖ solc is not installed. Run once (it is not added to package.json):');
    log(`    npm install --no-save solc@${cfg.solcVersion || '0.8.28'}`);
    log('  …or compile in Remix / Foundry and pass --artifact <path-to-json>.');
    process.exitCode = 1;
    return null;
  }
  const source = readFileSync(resolve(ROOT, cfg.source || 'contracts/SaiyavetRelics.sol'), 'utf8');
  const input = {
    language: 'Solidity',
    sources: { 'SaiyavetRelics.sol': { content: source } },
    settings: {
      optimizer: { enabled: true, runs: 200 },
      // KUB Chain compatibility: avoid PUSH0 (Shanghai) opcodes.
      evmVersion: 'paris',
      outputSelection: { '*': { SaiyavetRelics: ['abi', 'evm.bytecode.object'] } },
    },
  };
  const out = JSON.parse(solc.compile(JSON.stringify(input)));
  const errors = (out.errors ?? []).filter((e) => e.severity === 'error');
  for (const e of out.errors ?? []) log(`${e.severity}: ${e.formattedMessage}`);
  if (errors.length) {
    process.exitCode = 1;
    return null;
  }
  const c = out.contracts['SaiyavetRelics.sol'].SaiyavetRelics;
  const path = artifactPath(cfg);
  mkdirSync(dirname(path), { recursive: true });
  const artifact = { contractName: 'SaiyavetRelics', compiler: solc.version(), evmVersion: 'paris', abi: c.abi, bytecode: `0x${c.evm.bytecode.object}` };
  writeFileSync(path, `${JSON.stringify(artifact, null, 2)}\n`);
  log(`✔ compiled with solc ${solc.version()} → ${path} (${c.evm.bytecode.object.length / 2} bytes)`);
  return { ...artifact, path };
}

// ─────────────── main ───────────────
export async function main(argv = process.argv.slice(2)) {
  const args = parseArgs(argv);
  if (args.help) {
    log(readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').slice(1, 17).join('\n'));
    return;
  }
  const cfg = loadConfig();
  const networkName = args.network || cfg.defaultNetwork || 'testnet';
  const net = cfg.networks?.[networkName];
  if (!net) throw new Error(`Unknown network "${networkName}". Use one of: ${Object.keys(cfg.networks).join(', ')}`);
  const rpcUrl = process.env.SAIYAVET_RPC_URL || net.rpcUrl;
  const rpc = (method, params = []) => rpcCall(rpcUrl, method, params, { timeoutMs: 10_000 });

  if (args.compile) {
    const compiled = await compile(cfg);
    if (!compiled || !args.deploy) return;
  }

  let deployerKey = process.env.DEPLOYER_PRIVATE_KEY || null;
  if (!deployerKey && networkName === 'local') deployerKey = ANVIL_KEY_0;
  const deployer = deployerKey ? privateKeyToAddress(deployerKey) : null;
  const attestorKey = process.env.ATTESTOR_PRIVATE_KEY || deployerKey;
  const issuer = attestorKey ? privateKeyToAddress(attestorKey) : null;
  const relayerKey = process.env.RELAYER_PRIVATE_KEY || deployerKey;
  const relayer = relayerKey ? privateKeyToAddress(relayerKey) : null;
  const artifact = loadArtifact(artifactPath(cfg, args.artifact));

  log('══════════ ไสยเวทย์ (SAIYAVET) · SaiyavetRelics deploy tool ══════════');
  log(`network        ${net.name} (${networkName})`);
  log(`rpc            ${rpcUrl}`);
  log(`chainId        ${net.chainId} (expected)`);
  log(`explorer       ${net.explorerUrl ?? '—'}`);
  log(`artifact       ${artifact ? `${artifact.path} (${(artifact.bytecode.length - 2) / 2} bytes)` : 'missing (run --compile)'}`);
  log(`deployer       ${deployer ?? 'DEPLOYER_PRIVATE_KEY not set (read-only mode)'}${deployerKey === ANVIL_KEY_0 ? ' (Anvil #0 dev key)' : ''}`);
  log(`issuer         ${issuer ?? '—'}  (attestation signer; set ATTESTOR_PRIVATE_KEY on the server)`);
  log(`relayer        ${relayer ?? '—'}  (gas sponsor; set RELAYER_PRIVATE_KEY on the server)`);
  log(`player wallet  ${cfg.defaultPlayerWallet}`);
  log('compliance     no payable functions · KUB price 0 · soulbound · deterministic stats · gas-sponsored');

  // ── connectivity ──
  let chainId = null;
  try {
    chainId = Number(BigInt(await rpc('eth_chainId')));
    const [block, gasPrice] = await Promise.all([rpc('eth_blockNumber'), rpc('eth_gasPrice')]);
    log(`\n✔ RPC online   chainId=${chainId} block=${BigInt(block)} gasPrice=${Number(BigInt(gasPrice)) / 1e9} gwei`);
    if (chainId !== Number(net.chainId)) log(`⚠ chainId mismatch: RPC reports ${chainId}, config expects ${net.chainId}`);
    const balanceOf = async (addr) => BigInt(await rpc('eth_getBalance', [addr, 'latest']));
    if (deployer) log(`  deployer balance  ${fmtEth(await balanceOf(deployer), net.currency)}`);
    if (relayer && relayer !== deployer) log(`  relayer balance   ${fmtEth(await balanceOf(relayer), net.currency)}`);
    log(`  player balance    ${fmtEth(await balanceOf(cfg.defaultPlayerWallet), net.currency)} (players never need any)`);
  } catch (err) {
    log(`\n✖ RPC unreachable (${err.message}). Offline dry-run only.`);
    if (args.deploy) {
      process.exitCode = 1;
      return;
    }
  }

  // ── existing deployment ──
  if (net.contractAddress && chainId) {
    const code = await rpc('eth_getCode', [net.contractAddress, 'latest']).catch(() => '0x');
    if (code && code !== '0x') {
      const call = (data) => rpc('eth_call', [{ to: net.contractAddress, data }, 'latest']);
      const [nameHex, issuerHex, priceHex, lockedHex] = await Promise.all([
        call(selectorCall('name()')), call(selectorCall('issuer()')), call(selectorCall('KUB_PRICE()')),
        call(selectorCall('locked(uint256)', ['uint256'], [1])),
      ]);
      log(`\n✔ deployed at  ${net.contractAddress} (${(code.length - 2) / 2} bytes runtime)`);
      log(`  name=${decodeString(nameHex)} issuer=${decodeAddress(issuerHex)} KUB_PRICE=${decodeUint(priceHex)} locked=${decodeBool(lockedHex)}`);
      if (net.explorerUrl) log(`  ${net.explorerUrl}/address/${net.contractAddress}`);
      if (attestorKey && relayer) await smokeTestMint({ rpc, net, attestorKey, relayer, player: cfg.defaultPlayerWallet });
      if (!args.deploy) return;
      if (!args.yes) {
        log('\nA contract is already recorded for this network. Re-run with --deploy --yes to deploy a fresh one.');
        return;
      }
    } else {
      log(`\n⚠ config lists ${net.contractAddress} but no code exists there on this RPC.`);
    }
  }

  if (!args.deploy) {
    log('\nDry-run complete. To deploy:');
    if (!artifact) log('  1. npm install --no-save solc@0.8.28 && node contracts/deploy.mjs --compile');
    if (!deployerKey) log('  2. set DEPLOYER_PRIVATE_KEY (PowerShell: $env:DEPLOYER_PRIVATE_KEY="0x…")');
    log(`  3. node contracts/deploy.mjs --network ${networkName} --deploy`);
    return;
  }

  // ── deploy ──
  if (!deployerKey) throw new Error('DEPLOYER_PRIVATE_KEY is required for --deploy');
  if (!artifact) throw new Error('No compiled artifact. Run with --compile first (or pass --artifact).');
  if (!chainId) throw new Error('RPC unreachable');
  const data = artifact.bytecode + bytesToHex(abiEncode(['address', 'address'], [issuer, relayer])).slice(2);
  const [nonce, gasPrice] = await Promise.all([rpc('eth_getTransactionCount', [deployer, 'pending']), rpc('eth_gasPrice')]);
  const estimate = BigInt(await rpc('eth_estimateGas', [{ from: deployer, data, value: '0x0' }]));
  const gasLimit = (estimate * 12n) / 10n;
  const maxCost = gasLimit * BigInt(gasPrice);
  const balance = BigInt(await rpc('eth_getBalance', [deployer, 'latest']));
  log(`\n→ deploying: gas≈${estimate} limit=${gasLimit} maxCost=${fmtEth(maxCost, net.currency)} balance=${fmtEth(balance, net.currency)}`);
  if (balance < maxCost) throw new Error(`Insufficient ${net.currency}: fund ${deployer} first (faucet / organizer tKUB).`);

  const { rawTransaction, hash } = signLegacyTransaction({ nonce, gasPrice, gasLimit, to: null, value: 0n, data, chainId }, deployerKey);
  const txHash = (await rpc('eth_sendRawTransaction', [rawTransaction])) || hash;
  log(`  tx ${txHash}${net.explorerUrl ? `\n  ${net.explorerUrl}/tx/${txHash}` : ''}`);

  let receipt = null;
  for (let i = 0; i < 90 && !receipt; i++) {
    receipt = await rpc('eth_getTransactionReceipt', [txHash]).catch(() => null);
    if (!receipt) await new Promise((r) => setTimeout(r, 2000));
  }
  if (!receipt) throw new Error('Timed out waiting for the receipt. Check the explorer, then set contractAddress manually.');
  if (receipt.status !== '0x1') throw new Error(`Deployment reverted (status ${receipt.status})`);
  const address = toChecksumAddress(receipt.contractAddress);
  log(`✔ SaiyavetRelics deployed at ${address} (block ${BigInt(receipt.blockNumber)}, gasUsed ${BigInt(receipt.gasUsed)})`);
  if (net.explorerUrl) log(`  ${net.explorerUrl}/address/${address}`);

  const fresh = loadConfig();
  Object.assign(fresh.networks[networkName], { contractAddress: address, deployedAt: new Date().toISOString(), deployTxHash: txHash });
  saveConfig(fresh);
  log(`  saved → ${CONFIG_PATH} networks.${networkName}.contractAddress`);

  await smokeTestMint({ rpc, net: { ...net, contractAddress: address }, attestorKey, relayer, player: fresh.defaultPlayerWallet });

  log('\nStart the game server in on-chain mode:');
  if (networkName !== 'testnet') {
    log(`  $env:SAIYAVET_RPC_URL="${rpcUrl}"; $env:SAIYAVET_CHAIN_ID="${chainId}"; $env:SAIYAVET_CONTRACT_ADDRESS="${address}"`);
  }
  log('  $env:RELAYER_PRIVATE_KEY="0x…"; $env:ATTESTOR_PRIVATE_KEY="0x…"; node server/index.mjs');
}

/** eth_call a mint with a fresh attestation. Proves signatures and roles line up, and spends no gas. */
async function smokeTestMint({ rpc, net, attestorKey, relayer, player }) {
  const runId = onChainRunId('smoke', `${Date.now()}`);
  const deadline = Math.floor(Date.now() / 1000) + 600;
  const domain = { chainId: Number(net.chainId), verifyingContract: net.contractAddress };
  const message = { player, relicType: 2, runId, deadline };
  const { signature } = signDigest(mintDigest(domain, message), attestorKey);
  const data = encodeFunctionCall(MINT_FN, ['address', 'uint8', 'bytes32', 'uint64', 'bytes'], [player, 2, runId, deadline, signature]);
  try {
    const out = await rpc('eth_call', [{ from: relayer, to: net.contractAddress, data }, 'latest']);
    log(`✔ attestation smoke test (eth_call, no gas): mint would succeed → tokenId ${BigInt(out)}`);
  } catch (err) {
    // RelicAlreadyOwned means the signature checked out and only the duplicate guard tripped.
    const ownedSelector = keccakHex(utf8Bytes('RelicAlreadyOwned(address,uint8)')).slice(2, 10);
    const owned = String(err.message).includes(ownedSelector);
    log(owned ? '✔ attestation smoke test: player already owns the test relic (signature accepted)' : `⚠ attestation smoke test failed: ${err.message}`);
  }
}

const isEntry = process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (isEntry) {
  main().catch((err) => {
    console.error(`✖ ${err.message}`);
    process.exitCode = 1;
  });
}

