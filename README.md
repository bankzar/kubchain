# ไสยเวทย์ • SAIYAVET

> **Thai Dark Fantasy Webcam Hand-Mudra & Voice Spell-Casting Game on KUB Chain**  
> เกมร่ายอาคมไทยดาร์กแฟนตาซีด้วย **ท่ามือหน้ากล้อง (Hand Mudra)** และ **เสียงร่ายคาถา (Voice Casting)**  
> Built for **AI ARCADE ON KUB CHAIN powered by Tencent Cloud** (Dec 15, 2026)

> **คำชี้แจง / Disclaimer:** โลกสมมุติ ได้แรงบันดาลใจจากคติชนไทย ไม่ใช่พิธีกรรมจริง  
> *Original Thai-folklore-inspired dark fantasy — fictional world, not a real ritual, no third-party anime/wizard IP, 0 KUB price, zero gambling.*

---

## Visual Showcase · ภาพประกอบเกม

![SAIYAVET 16:9 Showcase Cover](./public/game/assets/art/cover-16x9.png)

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
1. **โหมดเนื้อเรื่อง / สังเวียนบอส (`เข้าสู่สังเวียน`)** — สู้บอสจริง บริหาร HP / MP / ค่าเงามืด (`Shadow 0–100`) ปัดป้องท่าโจมตีเมื่อขึ้นสัญญาณเตือน แล้วจารึกผลการรบเป็นยันต์ดิจิทัลบน **KUB Mainnet (`Chain ID 96`)** พร้อมรับ **Solana Cross-Chain Spirit Seal** คู่กัน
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

## Web3, USDT Utility & Solana Cross-Chain ("อาคมสองภพ")

- **Multi-Wallet Connect (`public/game/web3-kub.js`)**: ค้นหา **EIP-6963** อัตโนมัติ (รองรับ **KUB Wallet**, MetaMask, Rabby, OKX Wallet) สลับเข้า **KUB Mainnet (`Chain ID 96`, RPC `https://rpc.bitkubchain.io` + fallback `https://rpc.kubchain.io`)**, ส่งธุรกรรมแบบ Legacy `type: 0` พร้อม `eth_gasPrice` จริง และหน่วง polling `12 วินาที` (+ backoff 403/429) กัน Cloudflare rate limit
- **Player Self-Submit + Relayer (`contracts/SaiyavetRelics.sol`)**: นอกจากฝั่ง Relayer จ่ายแก๊สให้ ผู้เล่นที่เชื่อมกระเป๋ายังกด **`mintRelicSelf`** และ **`inscribeTrialSelf`** ขึ้น **KUB Mainnet** เองได้ทันที
- **USDT In-Game Utility — พานครูทองคำ (`0.01 USDT` บน KUB Mainnet)**:
  - ใช้ Bridged **USDT** (`0x21CdC3706B8C7B1836Df0E533Dd884069521350B`, 6 decimals) ปลดล็อกบัฟถาวร **DMG +15% · Crit +10% · Max MP +20 · Voice Threshold −5%**
  - ปฏิบัติตามมาตรฐานความปลอดภัยครบขั้นตอน: อ่าน `decimals()` → เช็ก `balanceOf` → **Tether approve-0 reset** → `approve(0.01 USDT)` → `unlockGoldenBlessing` บนสัญญา (ใช้ low-level call รองรับ USDT ที่ไม่คืน `bool`) → ยืนยัน `hasGoldenBlessing` บนเชน + แสดงลิงก์ `kubscan.com/tx/...`
- **Solana Cross-Chain Seal (`public/game/web3-solana.js`)**:
  - เชื่อม **Phantom / Solflare** จารึกตราข้ามภพผ่าน **SPL Memo Program v2** (`MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr`) บันทึกอ้างอิง KUB Contract, Seed, สายวิชา และแต้มตบะ ลง **Solana** (`Devnet` / `Mainnet`) แสดงลิงก์ **Solscan** พร้อม QR Code คู่กับ **KUBScan** ในหน้าสรุปผล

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
  app.js                    UI state machine, Practice Mode, Voice Gauge, wallet & cross-chain UI bindings
  web3-kub.js               Zero-dep EIP-6963 wallet discovery, legacy TXs, USDT approve-0 flow & receipt backoff
  web3-solana.js            Phantom / Solflare Memo v2 cross-chain seal & Solscan QR proof generator
  vfx-engine.js             15 bespoke layered Canvas 2D spell, spirit & summon cut-in VFX
  spirit-battle-vfx.js      Full-arena elemental cut-ins & projectile bursts for all 5 spirits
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
    art/                    10 PNG key/relic/arena artworks + 5 `.webp` spirits & `effects/*.webp` overlays
    audio/                  33 mastered CC0 `.mp3` SFX (22 base + 11 spirit climax/impact cues) + ATTRIBUTION.md
  vendor/                   MediaPipe Tasks Vision local ESM & WASM binaries
  models/                   `hand_landmarker.task` local hand landmark model
server/                     Zero-dependency Node 22+ HTTP server + API
  index.mjs                 HTTP server, static files, routes (exports createApp / createServer / startServer)
  saiyavet-service.mjs      Taba ledger, EIP-712 attestations, relayer, keccak/secp256k1/RLP/ABI toolkit
  ai-sponsors.mjs           Tencent Cloud TokenHub (Hunyuan) + ElevenLabs, with deterministic fallbacks
  safety-filter.mjs         Blocks third-party IP + ethnic/religious terms on every AI input/output
contracts/
  SaiyavetRelics.sol        Soulbound ERC-721/ERC-5192 + USDT Golden Blessing + Self-submit (`istanbul`)
  deploy-config.json        KUB Mainnet (96) + KUB Testnet (25925) + local EVM (31337) settings
  deploy.mjs                Zero-dependency status / compile (`istanbul`) / deploy tool
api/saiyavet/
  [...path].mjs             Vercel serverless wrapper reusing a shared `createApp()` singleton
vercel.json                 Vercel static `public/game` + API bundle + camera/mic Permissions-Policy
design-system/saiyavet/     Design system MASTER guide, CSS tokens & JSON tokens
tests/
  engine.test.mjs           58 unit/simulation tests (mudra, speech, CastController, combat, compliance)
  api.test.mjs              48 API, crypto, safety-filter, istanbul EVM, USDT & Vercel tests (Total: 106 tests)
```

---

## Quick Start · วิธีรันและทดสอบ

**Requirements:** Node.js `>= 22` (no npm dependencies to install) · Chrome / Edge 135+ Desktop recommended for live processed-mic speech recognition + webcam hand tracking (keyboard keys `1–8` and clickable spell cards work in any modern browser). The hand-tracking model and MediaPipe runtime are already included under `public/game/`; no separate model download is needed.

```powershell
cd D:\naruto\saiyavet
npm run dev                  # starts http://localhost:4199 (or: node server/index.mjs)
npm test                     # runs all 106 tests across tests/engine.test.mjs & tests/api.test.mjs
```

Open [http://localhost:4199](http://localhost:4199) in a browser. Allow camera and microphone access for hand and voice casting; the on-screen spell cards and keyboard keys `1–8` work as fallbacks. Run `npm test` to execute the optional test suite.

With no keys configured, the server runs in **`local-sim`** mode. The Taba ledger, EIP-712 attestations (signed with a public dev key) and the deterministic yantra seed all work identically to on-chain execution. Transaction hashes are deterministic local hashes and responses carry `simulated: true`.

---

## Competition Compliance (Clause 2)

| Clause | How SAIYAVET complies |
|---|---|
| **2(a) no token sale / ICO / revenue share** | No fungible token exists. Relics are soulbound NFTs with no monetary value: `locked()` is always `true`, and `transferFrom`, `safeTransferFrom`, `approve` and `setApprovalForAll` all revert with `Soulbound()`. |
| **2(b) Thai SEC MOP: 0 KUB gameplay** | The contract has **no `payable` function** and no `receive`/`fallback`, so any native KUB sent to it reverts. `KUB_PRICE = 0`. The 4 core Relics cost only earned off-chain Taba (and relayer sponsors gas). Optional Golden Altar Blessing uses fixed `0.01 USDT` utility (`unlockGoldenBlessing`) with `SAFE` transfer verification; `mint-relic` and `inscribe` reject any native payment fields (`400 PAYMENT_NOT_ALLOWED`). |
| **2(c) no gambling / gacha / lootbox** | Relic stats are fixed per `relicType` and written at deploy. There is no setter and no randomness opcode. Trial seeds are `keccak256` of the trial inputs and only drive cosmetic yantra art. Taba rewards are deterministic too (`tabaRewardForTrial`). |
| **2(d) no third-party IP, no religious/ethnic defamation** | Brand-new codebase separated from all prior demos. `server/safety-filter.mjs` screens chant text, Tencent outputs (titles, lore, taunts) and TTS text, blocking third-party anime/wizard terms, ethnic labels, and real Buddhist chants/rites. Unsafe AI output is replaced with pre-written original lines. The yantra SVG uses pure geometry with no script glyphs. |

---

## Sponsor Integrations

1. **KUB Chain Mainnet (`Chain ID: 96`):** `contracts/SaiyavetRelics.sol` (Soulbound ERC-721 + ERC-5192 + USDT Golden Blessing + on-chain trial inscription + deterministic `renderYantraSVG`, compiled with **`evmVersion: "istanbul"`**).
2. **USDT on KUB (`0x21CdC3706B8C7B1836Df0E533Dd884069521350B`):** Powers optional **"พานครูทองคำ (Golden Altar Blessing · 0.01 USDT)"** permanent buff with `approve(0)` guard and return-less Tether `transferFrom` support.
3. **Solana Cross-Chain (`MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr`):** Phantom / Solflare integration inscribing **KUB × Solana** victory proofs onto Solana with Solscan + QR verification.
4. **Tencent Cloud TokenHub (`hunyuan-turbos-latest`):** Powers `/api/saiyavet/boss-director` and `/api/saiyavet/inscribe` lore generation, wrapped with `safety-filter.mjs` and deterministic fallbacks.
5. **ElevenLabs (`eleven_v3`):** Proxied via `/api/saiyavet/tts` for dramatic Thai voice cues, falling back gracefully when offline.

---

## Smart Contract: `contracts/SaiyavetRelics.sol`

Solidity `^0.8.24`, self-contained (no OpenZeppelin), compiled with **`evmVersion: istanbul`** (rejects `PUSH0`/`MCOPY`/`TSTORE` for KUB Mainnet compatibility).

* **Roles**: `owner`, `issuer` (backend EIP-712 signer), `treasury`, `usdtToken`, `isRelayer[...]`. `Pausable`. Zero `payable` functions.
* **Relayer & Self-Submit paths**: `mintRelicWithAttestation` / `mintRelicSelf` and `inscribeTrial` / `inscribeTrialSelf`.
* **USDT Golden Altar Blessing**: `unlockGoldenBlessing(bytes32 runId)` pulls `usdtBlessingPrice` (`10_000` = `0.01 USDT`) via low-level `transferFrom` safe for return-less USDT, unlocks permanent `+1500 dmgBps`, `+1000 critBps`, `+20 mpBonus`, `-500 voiceThresholdDeltaBps`.
* `renderYantraSVG(seed, path)`: `pure`, returns geometric SVG. `locked(uint256)` always returns `true` (ERC-5192).

**Verified on `istanbul` local EVM:** Compiles with `solc 0.8.28` (`evmVersion: istanbul`) with zero warnings (**17,108 bytes** runtime, limit 24,576 bytes). Verified against `chainId: 96` EVM including Tether return-less `transferFrom` mock, `mintRelicSelf`, `inscribeTrialSelf`, `getPlayerRelicStats`, and revert guards.

---

## API Reference (`/api/saiyavet/*`)

| Route | Body / query | Response |
|---|---|---|
| `GET config` | — | `{ ok, network, chainId: 96, rpcUrl, fallbackRpcUrl, explorerUrl, contractAddress, mode, usdt, solana, sponsors, attestor, relayer, eip712, economy }` |
| `GET relics?wallet=0x…` | wallet optional (falls back to default wallet) | `{ ok, wallet, tabaBalance, ownedRelics[], relicsCatalog[], onChainStats, inscriptions[], goldenBlessing, goldenBlessingTx, solanaSeals[], kubTxHashes[] }` |
| `POST record-proof` | `{ wallet, kind: 'kub-tx'\|'usdt-blessing'\|'solana-seal', txHash, cluster?, solanaAddress?, runId?, seed?, titleTh? }` | `{ ok, wallet, kind, txHash, explorerUrl, verification, goldenBlessing, solanaSeals, kubTxHashes, onChainStats }` |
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
| `SAIYAVET_NETWORK` | Target network (`mainnet` default \| `testnet` \| `local`) |
| `SAIYAVET_CONTRACT_ADDRESS` | Overrides `networks[SAIYAVET_NETWORK].contractAddress` |
| `RELAYER_PRIVATE_KEY` | Relayer paying gas. With contract + key set, switches to live `mainnet` / `testnet` mode. |
| `SOLANA_CLUSTER`, `SOLANA_RPC_URL` | Solana cluster (`mainnet-beta` / `devnet`) & RPC endpoint |
| `ATTESTOR_PRIVATE_KEY` | EIP-712 signer (`issuer` on contract). Defaults to relayer key, or dev key in `local-sim`. |
| `SAIYAVET_RPC_URL`, `SAIYAVET_CHAIN_ID` | Point the server at another chain (e.g. local Anvil/Hardhat) |
| `SAIYAVET_MODE=local-sim` | Forces simulation even when keys are present |
| `SAIYAVET_STATE_FILE` | Optional JSON file for persistent Taba ledger (in-memory if unset) |

If a relay fails in testnet mode (RPC down, out of gas), the server keeps gameplay running smoothly: it records the attestation locally and returns `chainStatus: 'relay-failed-simulated'`.

---

## Deploying on KUB Mainnet (`Chain ID 96`) & Vercel HTTPS

### 1. Deploy Game on Vercel (Instant Public HTTPS for Camera, Mic & Mobile)
Import `https://github.com/bankzar/saiyavet` in Vercel — zero build step required (`vercel.json` serves `public/game/` and mounts `api/saiyavet/[...path].mjs`). Set optional environment variables (`SAIYAVET_CONTRACT_ADDRESS`, `RELAYER_PRIVATE_KEY`, `ATTESTOR_PRIVATE_KEY`, `TENCENT_API_KEY`, `ELEVENLABS_API_KEY`) in Vercel Project Settings.

### 2. Deploy Smart Contract on KUB Mainnet (`evmVersion: "istanbul"`)

```powershell
cd D:\naruto\saiyavet

# 0. Check KUB Mainnet RPC, gasPrice & balances (read-only)
node contracts/deploy.mjs --network mainnet

# 1. Compile with solc 0.8.28 (istanbul) into a scratch folder
npm install --no-save solc@0.8.28
node contracts/deploy.mjs --compile

# 2. Set deployer / attestor / relayer keys (legacy type-0 tx, ~30 gwei)
$env:DEPLOYER_PRIVATE_KEY="0x..."
$env:ATTESTOR_PRIVATE_KEY="0x..."
$env:RELAYER_PRIVATE_KEY="0x..."
node contracts/deploy.mjs --network mainnet

# 3. Deploy to KUB Mainnet (records contractAddress into deploy-config.json)
node contracts/deploy.mjs --network mainnet --deploy --yes

# 4. Run locally or update SAIYAVET_CONTRACT_ADDRESS on Vercel
node server/index.mjs
```

Explorer: `https://www.kubscan.com/address/<contract>`. Testnet (`--network testnet`, chain `25925`) is also supported for rehearsal.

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
