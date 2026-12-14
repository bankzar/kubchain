# ไสยเวทย์ • SAIYAVET

> **Thai Dark Fantasy Webcam Hand-Mudra & Voice Spell-Casting Game on KUB Chain**  
> เกมร่ายอาคมไทยดาร์กแฟนตาซีด้วย **ท่ามือหน้ากล้อง (Hand Mudra)** และ **เสียงร่ายคาถา (Voice Casting)**  
> Built for **AI ARCADE ON KUB CHAIN powered by Tencent Cloud** (Dec 15, 2026)

> **คำชี้แจง / Disclaimer:** โลกสมมุติ ได้แรงบันดาลใจจากคติชนไทย ไม่ใช่พิธีกรรมจริง  
> *Original Thai-folklore-inspired dark fantasy — fictional world, not a real ritual, no third-party anime/wizard IP, 0 KUB price, zero gambling.*

---

## Visual Showcase · ภาพประกอบเกม

| ฉากหลังสังเวียน (Shrine Arena) | บอส: ท้าวเงาแล้ง (Boss) |
| :---: | :---: |
| ![Shrine Arena](./public/game/assets/art/arena-shrine.png) | ![Boss Thao Ngao Laeng](./public/game/assets/art/boss-thao-ngao-laeng.png) |

| อัญเชิญ: ตัวมอม (Tua Mom) | อัญเชิญ: ควายธนู (Kwai Thanu) | จิตประทับร่าง: เสือสมิง (Saming) |
| :---: | :---: | :---: |
| ![Tua Mom](./public/game/assets/art/summon-tua-mom.png) | ![Kwai Thanu](./public/game/assets/art/summon-kwai-thanu.png) | ![Suea Saming](./public/game/assets/art/spirit-suea-saming.webp) |

| มีดหมออาคม (`meed-mor`) | ตะกรุดมหาอุด (`takrud`) | ลูกสะกดจิตนิ่ง (`luk-sakod`) | เขี้ยวเสือสมิง (`khiao-suea`) |
| :---: | :---: | :---: | :---: |
| ![Meed Mor](./public/game/assets/art/relic-meed-mor.png) | ![Takrud](./public/game/assets/art/relic-takrud.png) | ![Luk Sakod](./public/game/assets/art/relic-luk-sakod.png) | ![Khiao Suea](./public/game/assets/art/relic-khiao-suea.png) |

---

## Game Overview · แนวคิดและระบบการเล่นหลัก

ผู้เล่นสวมบทบาทจอมขมังเวทย์เผชิญหน้ากับ **ท้าวเงาแล้ง** (บอส 3 เฟส) โดยสามารถเลือกเล่นได้ทั้ง:
1. **โหมดเนื้อเรื่อง / สังเวียนบอส (`เข้าสู่สังเวียน`)** — สู้บอสจริง บริหาร HP / MP / ค่าเงามืด (`Shadow 0–100`) ปัดป้องท่าโจมตีเมื่อขึ้นสัญญาณเตือน แล้วจารึกผลการรบเป็นยันต์ดิจิทัลบน **KUB Chain Testnet**
2. **โหมดฝึกซ้อม (`ลานฝึกอาคม · โหมดซ้อมอิสระ`)** — ออกแบบมาสำหรับซ้อมมือ ซ้อมเสียง และเดโมบนเวที:
   - **HP / MP ไม่ลด · บอสไม่โจมตี · ไม่บันทึกขึ้นเชน**
   - **Pinned Drill Card**: คลิกคาถาใดก็ได้เพื่อปักหมุดดูลำดับมุทรา + คำร่าย + กดปุ่ม `ล้างลำดับท่า` (`resetSeals`) ได้ทันที
   - **Live Telemetry**: แสดงจำนวนมือ (`มือ 0/2`), มุทราที่ตรวจจับได้พร้อมเกณฑ์ (`%`), ข้อความเสียงที่จับได้พร้อมเกณฑ์ (`%`), และตัวนับ `ร่าย / อาคมสมบูรณ์`
   - **Quick 5-Spirit Switcher**: สลับทดลองจิตอัญเชิญทั้ง 5 ตนได้ตลอดเวลา และสลับเข้าสู้บอสจริงได้ในคลิกเดียว

---

## Dual-Input System · ระบบร่ายอาคม 2 ช่องทาง (OR + Empowered ×2)

สร้างด้วย `CastController` (`public/game/engine/cast-controller.js`) ที่แยกกล้องกับไมค์เป็นอิสระและไม่มี single-point-of-failure:

- **ช่องทางที่ 1 — Hand Mudras (`MediaPipe HandLandmarker`, 2 มือ):**
  - `lotus` **ประนมบัวแก้ว** — กางนิ้วทั้งห้าสองมือ ประกบปลายนิ้วเข้าหากันเหมือนกลีบบัว
  - `fang` **เขี้ยวพยัคฆ์** — ชูนิ้วชี้กับนิ้วก้อยทั้งสองมือ ไขว้ข้อมือเป็นเขี้ยว
  - `wing` **ปีกครุฑ** — ชูนิ้วชี้–กลางมือหนึ่งเป็นปีก อีกมือกำไว้
- **ช่องทางที่ 2 — Voice Casting + Accuracy Gauge (`Web Speech API th-TH / en` + `saiyavet-mic-gate` + Fuzzy Matcher):**
  - มี **เกจปรับความแม่นเสียง (`25%–90%`, ค่าเริ่มต้น `45%`)** แสดงแถบ `%` ความใกล้เคียงแบบเรียลไทม์ พร้อมโบนัสลดเกณฑ์อัตโนมัติจาก `ลูกสะกดจิตนิ่ง` / `ลิงลม`
  - สลับได้ 2 โหมด: **`ไมค์ปกติ`** (รับตรงเปิด AGC เหมาะกับไมค์โน้ตบุ๊ก/ห้องเงียบ) และ **`กรองฮอลล์`** (AudioWorklet Adaptive Noise Gate `-50 dB` + ปุ่ม **คาลิเบรต** สำหรับห้องจัดงานที่มีเสียงดัง)
  - รองรับ `interimFuzzy` ออกท่ารวดเร็วทันทีระหว่างพูด และ **เบาเสียงเกมลงเหลือ 28% อัตโนมัติ** (`Audio Ducking`) ขณะผู้เล่นพูด
- **ช่องทางสำรอง (Fallback) — ปุ่มบนหน้าจอ & คีย์บอร์ด `1–8`** (รับประกันเดโมบนเวทีเล่นได้เสมอแม้ไม่มีกล้อง/ไมค์)
- **กติกา `OR` และ `AND` (Empowered ×2):**
  - **ทำอย่างใดอย่างหนึ่ง (`OR`)**: ทำมุทราครบชุด **หรือ** พูดคำร่าย **หรือ** กดปุ่ม `1–8` ก็ร่ายคาถาได้ทันที
  - **ผสาน 2 ช่องทาง (`AND`) ภายใน `1.8 วินาที`**: เมื่อออกท่ามือและพูดคำร่ายคาถาเดียวกันไล่เลี่ยกัน จะอัปเกรดเป็น **อาคมสมบูรณ์ ×2 (`Empowered`)** เพิ่มพลังรุนแรงขึ้น **โดยไม่เสีย MP ซ้ำ**

---

## 3 Paths, 8 Spells & 5 Channeling Spirits

### 1. สายวิชาทั้ง 3 (Schools / Paths)

| ID | ชื่อไทย | English | จุดเด่นของสาย (ในสายตัวเองดาเมจ ×1.15) |
|---|---|---|---|
| `white` | **สายขาว · เพ่งกสิณสมาธิ** | White Path · Kasina Focus | ตั้งจิตเพ่งกสิณนิ่งๆ ฟื้น MP ลดเงามืด เกราะแน่น และ **สะสมพลังอัตโนมัติ** เมื่อประกบ `ประนมบัวแก้ว` ค้างไว้ 2.4 วินาที |
| `dark` | **สายดำ · อาคมต้องห้าม** | Dark Path · Forbidden Charms | อาคมโจมตีหนักหน่วง แลกกับการสะสม **เงามืด (`Shadow`)** ที่ต้องคุมไม่ให้ล้น 100 |
| `hybrid` | **สายผสม · อาคมสองภพ** | Hybrid Path · Two-Realm Craft | ผสานแสงเงาอย่างสมดุล เกราะยืนยาว และเปิดทางให้อัญเชิญสัตว์หิมพานต์ขั้นสูง |

### 2. คาถาและอัญเชิญทั้ง 8 ท่า (Keys `1–8`)

| # | ID | ชื่อคาถา | สาย | มุทรา (`sealSeq`) | MP | ผลลัพธ์หลัก (`relics-and-combat.js`) |
|---|---|---|---|---|---:|---|
| 1 | `phaeng-kasin` | **เพ่งกสิณ** | `white` | `lotus → lotus` | 0 | ฟื้น **+30 MP**, ลดเงามืด **−22**, เกราะ **2.6s**, คูลดาวน์ 3.5s |
| 2 | `kro-maha-ut` | **เกราะมหาอุด** | `white` | `lotus → wing` | 20 | DMG 10, ลดเงามืด **−8**, เกราะ **4.5s** (ปัดป้องและสะท้อนการตวัดของบอส) |
| 3 | `plook-khong` | **ปลุกของอาคม** | `dark` | `fang → fang` | 15 | DMG **30**, เงามืด **+12** |
| 4 | `mon-ngao-sakot` | **มนต์เงาสะกด** | `dark` | `fang → lotus` | 28 | DMG **52**, เงามืด **+20** |
| 5 | `khluen-song-phop` | **คลื่นสองภพ** | `hybrid` | `wing → wing` | 22 | DMG **40**, เงามืด **+6** |
| 6 | `an-choen-phithak` | **อัญเชิญพิทักษ์** | `hybrid` | `wing → fang` | 30 | DMG **14**, ลดเงามืด **−4**, เกราะ **6.0s** (ปัดป้องและสะท้อนกลับ) |
| 7 | `tua-mom` | **ตัวมอม** *(Ultimate)* | `hybrid` | `lotus → fang → wing` | 60 | DMG **120**, เงามืด +10, คูลดาวน์ 25s, **ขัดจังหวะการตวัดของบอสได้** |
| 8 | `kwai-thanu` | **ควายธนู** *(Ultimate)* | `hybrid` | `fang → wing → fang` | 80 | DMG **170**, เงามืด +14, คูลดาวน์ 30s, **ขัดจังหวะการตวัดของบอสได้** |

### 3. คาถาเชิญประทับร่าง (5 Channeling Spirits · 25 MP · 20 วินาที)

การอัญเชิญใช้ 25 MP เพื่อเปิดบัฟพร้อมโจมตีหนึ่งครั้ง ดาเมจเกิดเมื่อพลังพุ่งเข้าชนและเพิ่มตามค่าส่งเสริมการอัญเชิญและความเสียหาย ลานฝึกใช้ลองเอฟเฟกต์และเสียงได้โดยไม่ใช้ MP

| ID | วิญญาณผู้พิทักษ์ | English | มุทรา (`sealSeq`) | บัฟประทับร่าง |
|---|---|---|---|---|
| `naga` | **พญานาค** | Naga King | `lotus → fang → fang` | ป้องกัน **+15%** · ลดเงามืดที่รับ **−20%** |
| `garuda` | **พญาครุฑ** | Garuda King | `wing → lotus → wing` | พลังโจมตี (ATK) **+20%** · คริติคอล **+5%** |
| `suea-saming` | **เสือสมิง** | Saming Tiger | `fang → wing → wing` | ความเสียหาย **+10%** · คริติคอล **+15%** |
| `ling-lom` | **ลิงลม** | Wind Monkey | `wing → lotus → lotus` | ร่ายง่ายขึ้น (เสียง **−5%**, ท่ามือ **−4%**) · MP สูงสุด **+10** |
| `erawan` | **ช้างเอราวัณ** | Erawan Elephant | `lotus → fang → lotus` | พลังชีวิตสูงสุด **+40 HP** · พลังอัญเชิญ **+25%** |

---

## VFX & Audio Architecture · งานภาพเอฟเฟกต์และเสียงประกอบ

- **15 Bespoke Canvas 2D VFX (`public/game/vfx-engine.js`)**:
  - Multi-layer 8-effect queue, screen shake, compass fallback, และรองรับ `prefers-reduced-motion`
  - ออกแบบเฉพาะแต่ละท่า: วงกสิณดอกบัว, เกราะหกเหลี่ยม, คมมีดอาคม, โซ่เงา, คลื่นสองภพซูเปอร์โนวา, เสาพิทักษ์, คัตอินล้อหมุนและกรงเล็บ `ตัวมอม`, คัตอินเพลิงและห่าลูกธนู 16 ดอก `ควายธนู`, ออร่า 5 จิตประทับร่าง, ท่าฟาด/ปัดป้องบอส, มงกุฎสายฟ้า Empowered และแฟลช Crit
- **22 Sound Effects + Web Audio Engine (`public/game/audio.js`)**:
  - เสียงคาถาส่วนใหญ่มิกซ์และจำกัดพีคด้วย FFmpeg จากไฟล์ **CC0 1.0 Public Domain** บน OpenGameArt ส่วนเสียงจิตอัญเชิญทั้งห้าสังเคราะห์ให้ตรงกับจังหวะปะทะในเกม
  - ดูรายละเอียดที่มาเสียงทั้งหมดได้ที่ [public/game/assets/audio/ATTRIBUTION.md](./public/game/assets/audio/ATTRIBUTION.md)
  - มี Audio Limiter, Voice Cap (`8` เสียง), Mute Toggle (`#muteBtn`), Synth Fallback และ auto-duck เหลือ 28% เมื่อระบบตรวจจับเสียงพูด

---

## Equipment Relics NFT (Soulbound · 0 KUB · Gas Sponsored)

ผู้เล่นชนะการต่อสู้หรือจารึกผลการรบเพื่อรับ **แต้มตบะ (Taba)** (แต้มในเกมล้วน ไม่มีมูลค่าเป็นเงิน) แล้วนำไปหลอม **Relic NFT (ERC-721 / ERC-5192 Soulbound)** บน KUB Chain โดย **Relayer จ่ายค่า Gas ให้ทั้งหมด (0 KUB)** — ออกแบบให้ **ลดเกณฑ์ความเหมือนของเสียงและท่ามือได้จริง** รวมถึงเพิ่ม Crit / DMG / ATK / DEF / MP / Summon:

| `relicType` | ID & ชื่อไทย | ค่าพลังคงที่บนเชน (`basis points` / หน่วย) | ผลต่อเกมเพลย์ | ราคาแต้มตบะ |
|---:|---|---|---|---:|
| `0` | `meed-mor` **มีดหมออาคม** | `dmg +2500`, `crit +1500` | DMG +25% · Crit +15% | 120 |
| `1` | `takrud` **ตะกรุดมหาอุด** | `def +3000`, `mp +25`, `shadowReduction +3000` | DEF +30% · Max MP +25 · ลดเงามืด 30% | 100 |
| `2` | `luk-sakod` **ลูกสะกดจิตนิ่ง** | `voiceThreshold -1000`, `mudraThreshold -800` | เกณฑ์เสียง `80% → 70%` · เกณฑ์ท่ามือ `35% → 27%` | 150 |
| `3` | `khiao-suea` **เขี้ยวเสือสมิง** | `atk +2000`, `crit +2000`, `summon +3000` | ATK +20% · Crit +20% · พลังอัญเชิญ +30% | 180 |

> กระเป๋าใหม่เริ่มต้นที่ **200 Taba** เพียงพอสำหรับหลอม Relic ชิ้นแรกได้ทันที และการจารึกผลรบแต่ละครั้งได้รับเพิ่ม **20–80 Taba**

---

## Project Structure · โครงสร้างโปรเจกต์

```text
public/game/                Frontend (served at / by Node server)
  index.html                4 views (Intro, Battle + Practice Mode, Relic Shrine, Victory + QR)
  styles.css                Thai Dark Fantasy responsive layout & accessibility
  app.js                    UI state machine, Practice Mode drills, combat & blockchain shrine bindings
  vfx-engine.js             15 bespoke layered Canvas 2D spell, spirit & summon cut-in VFX
  audio.js                  Web Audio SFX engine (voice limiter, 28% mic ducking, mute, synth fallback)
  yantra-svg.js             Geometric yantra SVG renderer & deterministic QR code generator
  engine/
    relics-and-combat.js    Pure combat, path, spirit, relic stat & SaiyavetBattle simulation engine
    cast-controller.js      Dual-input CastController (OR cast, 1.8s AND Empowered x2, hold meditate)
    mudra-detector.js       MediaPipe 21-landmark 2-hand classifier (lotus, fang, wing)
    speech-matcher.js       Thai/English alias & normalized Levenshtein fuzzy spell matcher
    microphone.js           Web Audio processed speech stream (Chrome/Edge 135+)
    mic-gate.js             Adaptive hall noise-gate controller
    mic-worklet.js          AudioWorklet processor (`saiyavet-mic-gate`)
  assets/
    art/                    9 original PNG artworks (arena, boss, 2 summons, 1 spirit, 4 relics)
    audio/                  Game sound effects + ATTRIBUTION.md
  vendor/                   MediaPipe Tasks Vision local ESM & WASM binaries
  models/                   `hand_landmarker.task` local hand landmark model
server/                     Zero-dependency Node 22+ HTTP server + API
  index.mjs                 HTTP server, static files, routes (exports createApp / createServer / startServer)
  saiyavet-service.mjs      Taba ledger, EIP-712 attestations, relayer, keccak/secp256k1/RLP/ABI toolkit
  ai-sponsors.mjs           Tencent Cloud TokenHub (Hunyuan) + ElevenLabs, with deterministic fallbacks
  safety-filter.mjs         Blocks third-party IP + ethnic/religious terms on every AI input/output
contracts/
  SaiyavetRelics.sol        Soulbound ERC-721/ERC-5192 relics + trial inscription registry (no imports)
  deploy-config.json        KUB Testnet (25925) + local EVM (31337) settings
  deploy.mjs                Zero-dependency status / compile / deploy tool
design-system/saiyavet/     Design system MASTER guide, CSS tokens & JSON tokens
tests/
  engine.test.mjs           56 unit/simulation tests (mudra, speech, CastController, combat, compliance)
  api.test.mjs              31 API, crypto, safety-filter & compliance tests (Total: 87 tests)
```

---

## Quick Start · วิธีรันและทดสอบ

**Requirements:** Node.js `>= 22` (no npm dependencies to install) · Chrome / Edge 135+ Desktop recommended for live processed-mic speech recognition + webcam hand tracking (keyboard keys `1–8` and clickable spell cards work in any modern browser). The hand-tracking model and MediaPipe runtime are already included under `public/game/`; no separate model download is needed.

From the project folder, run:

```sh
npm run dev                  # starts http://localhost:4199
```

Open [http://localhost:4199](http://localhost:4199) in a browser. Allow camera and microphone access for hand and voice casting; the on-screen spell cards and keyboard keys `1–8` work as fallbacks. Run `npm test` to execute the optional test suite.

With no keys configured, the server runs in **`local-sim`** mode. The Taba ledger, EIP-712 attestations (signed with a public dev key) and the deterministic yantra seed all work identically to on-chain execution. Transaction hashes are deterministic local hashes and responses carry `simulated: true`.

---

## Competition Compliance (Clause 2)

| Clause | How SAIYAVET complies |
|---|---|
| **2(a) no token sale / ICO / revenue share** | No fungible token exists. Relics are soulbound NFTs with no monetary value: `locked()` is always `true`, and `transferFrom`, `safeTransferFrom`, `approve` and `setApprovalForAll` all revert with `Soulbound()`. |
| **2(b) Thai SEC MOP: no payment** | The contract has **no `payable` function** and no `receive`/`fallback`, so any KUB sent to it reverts. `KUB_PRICE = 0`. The API rejects any request carrying `value`, `price`, `kub`, `usdt`, `thb`, `payment…` and similar fields (`400 PAYMENT_NOT_ALLOWED`). Relics cost only earned off-chain Taba. The server's relayer pays gas, so players pay **0 KUB**. |
| **2(c) no gambling / gacha / lootbox** | Relic stats are fixed per `relicType` and written at deploy. There is no setter and no randomness opcode. Trial seeds are `keccak256` of the trial inputs and only drive cosmetic yantra art. Taba rewards are deterministic too (`tabaRewardForTrial`). |
| **2(d) no third-party IP, no religious/ethnic defamation** | Brand-new codebase separated from all prior demos. `server/safety-filter.mjs` screens chant text, Tencent outputs (titles, lore, taunts) and TTS text, blocking third-party anime/wizard terms, ethnic labels, and real Buddhist chants/rites. Unsafe AI output is replaced with pre-written original lines. The yantra SVG uses pure geometry with no script glyphs. |

---

## Sponsor Integrations

1. **KUB Chain (`Testnet Chain ID: 25925`):** `contracts/SaiyavetRelics.sol` (Soulbound ERC-721 + ERC-5192 + on-chain trial inscription + deterministic pure-Solidity `renderYantraSVG`) relayed via backend relayer so users need **0 KUB** to play or forge.
2. **Tencent Cloud TokenHub (`hunyuan-turbos-latest`):** Powers `/api/saiyavet/boss-director` (adaptive Thai boss taunts & strategy based on combat telemetry) and `/api/saiyavet/inscribe` (unique Thai battle lore & title), wrapped with `safety-filter.mjs` and deterministic offline fallbacks.
3. **ElevenLabs (`eleven_v3`):** Proxied via `/api/saiyavet/tts` to voice dramatic Thai boss/narrator announcements when `ELEVENLABS_API_KEY` is configured, gracefully falling back to client audio when offline.

---

## Smart Contract: `contracts/SaiyavetRelics.sol`

Solidity `^0.8.24`, self-contained (no OpenZeppelin), compiled with `evmVersion: paris` (no `PUSH0` opcode, for KUB Chain compatibility).

* **Roles**: `owner` (admin and pause), `issuer` (the game server key that signs EIP-712 attestations), `isRelayer[...]` (accounts allowed to submit and pay gas). `Pausable`.
* **EIP-712 domain** is `SaiyavetRelics` / version `1` / chainId / contract address.
  * `MintRelic(address player,uint8 relicType,bytes32 runId,uint64 deadline)`
  * `InscribeTrial(address player,uint8 path,uint8 bossId,uint16 sealMask,bytes32 chantHash,uint32 durationMs,bytes32 runId,uint64 deadline)`
* **Replay protection**: `consumedRun[runId]` and a `deadline`. ECDSA uses `ecrecover` with low-s and v checks.
* `mintRelicWithAttestation(player, relicType, runId, deadline, sig)`: one relic of each type per player, emits `Transfer` + `Locked` + `RelicMinted`.
* `inscribeTrial(player, path, bossId, sealMask, chantHash, durationMs, runId, deadline, sig)`: computes
  `seed = keccak256(abi.encode(chainid, this, player, path, bossId, sealMask, chantHash, durationMs, runId))` and emits `TrialInscribed`.
* `getPlayerRelicStats(player)`: sums the stats of every relic the player owns (soulbound relics are always equipped).
* `renderYantraSVG(seed, path)`: `pure`, returns geometric SVG. `inscriptionSVG(id)` and `tokenURI` are fully on-chain (base64 JSON).
* `locked(uint256) external pure returns (bool)` always returns `true` (ERC-5192). `supportsInterface` covers `165`, `721`, `721-Metadata`, and `5192`.

**Verified on local EVM before handoff:** The contract compiled cleanly with `solc 0.8.28` with zero warnings (14.7 KB runtime), deployed via `deploy.mjs`, relayed live mint + inscription txs, matched `renderYantraSVG` output byte-for-byte with JS across 25/25 seeds, and reverted replays, forged signatures, unauthorized relayers, transfers, and direct KUB sends.

---

## API Reference (`/api/saiyavet/*`)

| Route | Body / query | Response |
|---|---|---|
| `GET config` | — | `{ ok, chainId: 25925, rpcUrl, explorerUrl, contractAddress, mode: 'local-sim'\|'testnet', sponsors: { kubChain, tencentConfigured, elevenLabsConfigured }, attestor, relayer, eip712, economy }` |
| `GET relics?wallet=0x…` | wallet optional (falls back to default wallet) | `{ ok, wallet, tabaBalance, ownedRelics[], relicsCatalog[], onChainStats, inscriptions[] }` |
| `POST mint-relic` | `{ wallet, relicId, tabaSpent, runId }` | `{ ok, tokenId, relicId, tabaBalance, ownedRelics, txHash, explorerUrl, onChainStats, attestationSignature, attestation, chainStatus, simulated, kubCost: '0' }` |
| `POST inscribe` | `{ wallet, path, bossId, sealMask, chantHash, durationMs, runId }` | `{ ok, inscriptionId, seed, titleTh, loreTh, txHash, explorerUrl, yantraParams (incl. svg), attestationSignature, tabaEarned, tabaBalance }` |
| `POST boss-director` | `{ path, attackCount, shieldCount, comboCount, shadow, hpPct }` | `{ ok, strategy, tauntTh, voiceCue, intensity, provider: 'tencent'\|'fallback' }` |
| `POST tts` | `{ text, voiceId? }` | `{ ok: true, provider: 'elevenlabs', mimeType, audioBase64 }` or `{ ok: false, fallback: true, reason }` |
| `GET yantra.svg?seed=0x…&path=0` | — | `image/svg+xml` (identical to contract output) |
| `GET health` | — | `{ ok }` |

* `path` accepts `0–3` or the frontend school ids `white`, `dark`, `hybrid`, plus `wanderer` (legacy aliases `voice`, `mudra`, `summon`, `balanced` also accepted).
* `chantHash` accepts a 32-byte hex string, or plain text (safety-checked, then hashed with keccak256).
* `runId` accepts `1–128` characters from `[A-Za-z0-9:_.-]`. Each `runId` works once per action (`keccak256("saiyavet:<mint|inscribe>:<runId>")`).
* Error format: `{ ok: false, error: CODE, message }` (`INSUFFICIENT_TABA` 422, `RUN_ALREADY_CONSUMED` 409, `RELIC_ALREADY_OWNED` 409, `PAYMENT_NOT_ALLOWED` 400, `TABA_MISMATCH` 400, `SAFETY_BLOCKED` 422, `INVALID_*` 400).

---

## Environment Variables

| Var | Purpose |
|---|---|
| `PORT` / `HOST` | Listen address (default `4199` / `0.0.0.0`) |
| `TENCENT_API_KEY` | Enables Tencent Cloud TokenHub (`https://tokenhub-intl.tencentcloudmaas.com/v1/chat/completions`) |
| `TENCENT_MODEL`, `TENCENT_TIMEOUT_MS`, `TENCENT_TOKENHUB_URL` | Defaults: `hunyuan-turbos-latest`, `4500`, URL above |
| `ELEVENLABS_API_KEY`, `ELEVENLABS_VOICE_ID`, `ELEVENLABS_MODEL_ID` | Enables the TTS proxy (default model `eleven_v3`) |
| `SAIYAVET_CONTRACT_ADDRESS` | Overrides `networks.testnet.contractAddress` |
| `RELAYER_PRIVATE_KEY` | Relayer that pays gas. With a contract address set, switches server to **testnet** mode. |
| `ATTESTOR_PRIVATE_KEY` | EIP-712 signer (`issuer` on contract). Defaults to relayer key, or dev key in `local-sim`. |
| `SAIYAVET_RPC_URL`, `SAIYAVET_CHAIN_ID` | Point the server at another chain (e.g. local Anvil/Hardhat) |
| `SAIYAVET_MODE=local-sim` | Forces simulation even when keys are present |
| `SAIYAVET_STATE_FILE` | Optional JSON file for persistent Taba ledger (in-memory if unset) |

If a relay fails in testnet mode (RPC down, out of gas), the server keeps gameplay running smoothly: it records the attestation locally and returns `chainStatus: 'relay-failed-simulated'`.

---

## Deploying on KUB Testnet (Dec 15 Morning, Once Organizer `tKUB` Arrives)

Deployment requires ~3.5M gas (~`0.105 tKUB` at 30 gwei observed on `https://rpc-testnet.bitkubchain.io`). Relayed mints and trial inscriptions cost far less and are always paid by the relayer, never the player.

```powershell
cd D:\naruto\saiyavet

# 0. Read-only status check: RPC reachable, chainId 25925, balances. Safe to run any time.
node contracts/deploy.mjs

# 1. Compile once (solc is NOT added to package.json)
npm install --no-save solc@0.8.28
node contracts/deploy.mjs --compile        # -> contracts/build/SaiyavetRelics.json

# 2. Keys: the deployer receives the organizer tKUB. It can also act as relayer and attestor,
#    or use separate keys.
$env:DEPLOYER_PRIVATE_KEY="0x..."
$env:ATTESTOR_PRIVATE_KEY="0x..."   # optional, defaults to the deployer
$env:RELAYER_PRIVATE_KEY="0x..."    # optional, defaults to the deployer
node contracts/deploy.mjs           # confirm the deployer balance is >= 0.15 tKUB

# 3. Deploy. Writes contractAddress into deploy-config.json, then runs a gas-free eth_call
#    test mint to prove the attestation signature and relayer role line up.
node contracts/deploy.mjs --deploy

# 4. Run the game on-chain (use the SAME attestor/relayer keys)
node server/index.mjs               # banner shows mode=testnet and the contract address
```

Explorer: `https://testnet.kubscan.com/address/<contract>`. Every relayed mint and inscription returns `explorerUrl` pointing to `.../tx/<hash>`.

> **Security:** Never commit private keys or `.env` files. Set them only as environment variables in the shell running the server.

### Local EVM Rehearsal (Anvil / Hardhat on `127.0.0.1:8545`)

```powershell
anvil                                                   # or: npx hardhat node
node contracts/deploy.mjs --network local --deploy      # uses Anvil account #0 if unset
$env:SAIYAVET_RPC_URL="http://127.0.0.1:8545"; $env:SAIYAVET_CHAIN_ID="31337"
$env:SAIYAVET_CONTRACT_ADDRESS="<printed address>"
$env:RELAYER_PRIVATE_KEY="0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80"   # Anvil #0 (public dev key)
node server/index.mjs
```

`deploy.mjs` also accepts Foundry or Hardhat artifacts via `--artifact <path>`. Pass `--deploy --yes` to replace an existing recorded contract.
