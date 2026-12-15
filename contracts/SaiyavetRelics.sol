// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title  SaiyavetRelics — ไสยเวทย์ (SAIYAVET) soulbound Equipment Relics + Trial Inscription Registry
/// @notice Self-contained contract with no external imports, built for KUB Mainnet (chainId 96,
///         compiled with evmVersion `istanbul`: no PUSH0 / MCOPY / TSTORE / BASEFEE opcodes).
///         - there are NO payable functions and no receive/fallback, so any native KUB sent
///           here reverts. The KUB price for minting or gameplay is always 0;
///         - relics are unlocked with in-game "แต้มตบะ (Taba)" points, tracked off-chain by the
///           game server, which signs an EIP-712 attestation. Either a gas-sponsored relayer
///           submits it (player pays 0 KUB) or the player self-submits it from their own wallet;
///         - relic stats are fixed per relicType, with NO randomness, gacha or lootboxes;
///         - the optional "Golden Altar Blessing" is a fixed, deterministic in-game utility bought
///           once per wallet with bridged USDT (default 0.01 USDT). It is not a token sale;
///         - tokens are soulbound (ERC-5192 `locked` == true): every transfer/approval reverts.
contract SaiyavetRelics {
    // ───────────────────────────── Errors ─────────────────────────────
    error NotOwner();
    error NotRelayer();
    error ContractPaused();
    error ZeroAddress();
    error InvalidRelicType(uint8 relicType);
    error InvalidPath(uint8 path);
    error AttestationExpired(uint64 deadline);
    error RunAlreadyConsumed(bytes32 runId);
    error RelicAlreadyOwned(address player, uint8 relicType);
    error InvalidSignature();
    error NonexistentToken(uint256 tokenId);
    error Soulbound();
    error UsdtNotConfigured();
    error UsdtTransferFailed();
    error BlessingAlreadyUnlocked(address player);

    // ───────────────────────────── Events ─────────────────────────────
    event Transfer(address indexed from, address indexed to, uint256 indexed tokenId);
    event Approval(address indexed owner, address indexed approved, uint256 indexed tokenId);
    event ApprovalForAll(address indexed owner, address indexed operator, bool approved);
    /// @dev ERC-5192 minimal soulbound interface.
    event Locked(uint256 tokenId);

    event OwnershipTransferred(address indexed previousOwner, address indexed newOwner);
    event IssuerUpdated(address indexed previousIssuer, address indexed newIssuer);
    event RelayerUpdated(address indexed relayer, bool allowed);
    event Paused(address account);
    event Unpaused(address account);
    event UsdtTokenUpdated(address indexed previousToken, address indexed newToken);
    event TreasuryUpdated(address indexed previousTreasury, address indexed newTreasury);
    event UsdtBlessingPriceUpdated(uint256 previousPrice, uint256 newPrice);
    event GoldenBlessingUnlocked(address indexed player, uint256 usdtAmount, bytes32 indexed runId);

    event RelicMinted(address indexed player, uint256 indexed tokenId, uint8 indexed relicType, bytes32 runId);
    event TrialInscribed(
        uint256 indexed inscriptionId,
        address indexed player,
        uint8 path,
        uint8 bossId,
        uint16 sealMask,
        bytes32 chantHash,
        uint32 durationMs,
        bytes32 indexed runId,
        bytes32 seed
    );

    // ───────────────────────────── Types ─────────────────────────────
    /// @dev Basis points (1 bp = 0.01%). Negative values lower a detection threshold (easier casting).
    struct RelicStats {
        int32 dmgBps;
        int32 critBps;
        int32 defBps;
        int32 mpBonus;
        int32 shadowReductionBps;
        int32 voiceThresholdDeltaBps;
        int32 mudraThresholdDeltaBps;
        int32 atkBps;
        int32 summonBps;
    }

    struct Inscription {
        address player;
        uint8 path;
        uint8 bossId;
        uint16 sealMask;
        uint32 durationMs;
        uint64 inscribedAt;
        bytes32 chantHash;
        bytes32 runId;
        bytes32 seed;
    }

    struct TrialInput {
        address player;
        uint8 path;
        uint8 bossId;
        uint16 sealMask;
        bytes32 chantHash;
        uint32 durationMs;
        bytes32 runId;
        uint64 deadline;
    }

    // ───────────────────────────── Constants ─────────────────────────────
    string public constant name = "Saiyavet Relics";
    string public constant symbol = "SAIYA";
    uint8 public constant RELIC_TYPE_COUNT = 4;
    uint8 public constant PATH_COUNT = 4;
    /// @notice Price to mint or play, in native KUB. Always zero (Thai SEC MOP compliance).
    uint256 public constant KUB_PRICE = 0;

    bytes32 private constant _DOMAIN_TYPEHASH =
        keccak256("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)");
    bytes32 private constant _NAME_HASH = keccak256("SaiyavetRelics");
    bytes32 private constant _VERSION_HASH = keccak256("1");

    bytes32 public constant MINT_TYPEHASH =
        keccak256("MintRelic(address player,uint8 relicType,bytes32 runId,uint64 deadline)");
    bytes32 public constant TRIAL_TYPEHASH = keccak256(
        "InscribeTrial(address player,uint8 path,uint8 bossId,uint16 sealMask,bytes32 chantHash,uint32 durationMs,bytes32 runId,uint64 deadline)"
    );

    /// @dev ERC-20 `transferFrom(address,address,uint256)` selector.
    bytes4 private constant _TRANSFER_FROM = 0x23b872dd;

    /// @dev secp256k1n / 2 — upper bound for canonical (low-s) signatures.
    uint256 private constant _HALF_ORDER = 0x7FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF5D576E7357A4501DDFE92F46681B20A0;

    /// @dev 24 points on a radius-120 circle centred at (200,200), every 15°. Stored as x-80.
    ///      y(k) = x((k + 18) % 24).
    bytes private constant _RING_X = hex"F0ECE0CDB49778593C231004000410233C597897B4CDE0EC";

    // ───────────────────────────── Storage ─────────────────────────────
    address public owner;
    address public issuer;
    bool public paused;
    mapping(address => bool) public isRelayer;

    uint256 private _nextTokenId = 1;
    uint256 public totalSupply;
    mapping(uint256 => address) private _ownerOf;
    mapping(address => uint256) private _balanceOf;
    mapping(uint256 => uint8) public relicTypeOf;
    /// @notice tokenId of `player`'s relic of `relicType`, or 0 if none.
    mapping(address => mapping(uint8 => uint256)) public relicTokenOf;

    /// @notice Replay protection shared by mint + inscribe attestations.
    mapping(bytes32 => bool) public consumedRun;

    uint256 public inscriptionCount;
    mapping(uint256 => Inscription) private _inscriptions;

    mapping(uint8 => RelicStats) private _relicStats;

    /// @notice Bridged USDT on KUB (6 decimals). Like Tether USDT, its transferFrom returns no bool.
    address public usdtToken;
    /// @notice Receives Golden Altar Blessing USDT. Defaults to the deployer.
    address public treasury;
    /// @notice Golden Altar Blessing price in USDT base units (10_000 = 0.01 USDT at 6 decimals).
    uint256 public usdtBlessingPrice = 10_000;
    mapping(address => bool) public hasGoldenBlessing;
    uint256 public totalUsdtBlessings;

    uint256 private immutable _cachedChainId;
    bytes32 private immutable _cachedDomainSeparator;

    // ───────────────────────────── Modifiers ─────────────────────────────
    modifier onlyOwner() {
        if (msg.sender != owner) revert NotOwner();
        _;
    }

    modifier onlyRelayer() {
        if (!isRelayer[msg.sender] && msg.sender != owner) revert NotRelayer();
        _;
    }

    modifier whenNotPaused() {
        if (paused) revert ContractPaused();
        _;
    }

    // ───────────────────────────── Constructor ─────────────────────────────
    constructor(address issuer_, address relayer_, address usdtToken_) {
        if (issuer_ == address(0)) revert ZeroAddress();
        owner = msg.sender;
        issuer = issuer_;
        treasury = msg.sender;
        usdtToken = usdtToken_; // may be zero: the blessing then reverts with UsdtNotConfigured
        emit TreasuryUpdated(address(0), msg.sender);
        if (usdtToken_ != address(0)) emit UsdtTokenUpdated(address(0), usdtToken_);
        emit OwnershipTransferred(address(0), msg.sender);
        emit IssuerUpdated(address(0), issuer_);
        if (relayer_ != address(0)) {
            isRelayer[relayer_] = true;
            emit RelayerUpdated(relayer_, true);
        }

        _cachedChainId = block.chainid;
        _cachedDomainSeparator = _buildDomainSeparator();

        // Fixed relic stats, one entry per relicType. There is no setter.
        // 0: มีดหมอ (meed-mor)
        _relicStats[0] = RelicStats({
            dmgBps: 2500, critBps: 1500, defBps: 0, mpBonus: 0, shadowReductionBps: 0,
            voiceThresholdDeltaBps: 0, mudraThresholdDeltaBps: 0, atkBps: 0, summonBps: 0
        });
        // 1: ตะกรุด (takrud)
        _relicStats[1] = RelicStats({
            dmgBps: 0, critBps: 0, defBps: 3000, mpBonus: 25, shadowReductionBps: 3000,
            voiceThresholdDeltaBps: 0, mudraThresholdDeltaBps: 0, atkBps: 0, summonBps: 0
        });
        // 2: ลูกสะกด (luk-sakod)
        _relicStats[2] = RelicStats({
            dmgBps: 0, critBps: 0, defBps: 0, mpBonus: 0, shadowReductionBps: 0,
            voiceThresholdDeltaBps: -1000, mudraThresholdDeltaBps: -800, atkBps: 0, summonBps: 0
        });
        // 3: เขี้ยวเสือ (khiao-suea)
        _relicStats[3] = RelicStats({
            dmgBps: 0, critBps: 2000, defBps: 0, mpBonus: 0, shadowReductionBps: 0,
            voiceThresholdDeltaBps: 0, mudraThresholdDeltaBps: 0, atkBps: 2000, summonBps: 3000
        });
    }

    // ───────────────────────────── Admin ─────────────────────────────
    function transferOwnership(address newOwner) external onlyOwner {
        if (newOwner == address(0)) revert ZeroAddress();
        emit OwnershipTransferred(owner, newOwner);
        owner = newOwner;
    }

    function setIssuer(address newIssuer) external onlyOwner {
        if (newIssuer == address(0)) revert ZeroAddress();
        emit IssuerUpdated(issuer, newIssuer);
        issuer = newIssuer;
    }

    function setRelayer(address relayer, bool allowed) external onlyOwner {
        if (relayer == address(0)) revert ZeroAddress();
        isRelayer[relayer] = allowed;
        emit RelayerUpdated(relayer, allowed);
    }

    function setUsdtToken(address newToken) external onlyOwner {
        if (newToken == address(0)) revert ZeroAddress();
        emit UsdtTokenUpdated(usdtToken, newToken);
        usdtToken = newToken;
    }

    function setTreasury(address newTreasury) external onlyOwner {
        if (newTreasury == address(0)) revert ZeroAddress();
        emit TreasuryUpdated(treasury, newTreasury);
        treasury = newTreasury;
    }

    function setUsdtBlessingPrice(uint256 newPrice) external onlyOwner {
        emit UsdtBlessingPriceUpdated(usdtBlessingPrice, newPrice);
        usdtBlessingPrice = newPrice;
    }

    function pause() external onlyOwner {
        paused = true;
        emit Paused(msg.sender);
    }

    function unpause() external onlyOwner {
        paused = false;
        emit Unpaused(msg.sender);
    }

    // ───────────────────────────── EIP-712 ─────────────────────────────
    function DOMAIN_SEPARATOR() public view returns (bytes32) {
        return block.chainid == _cachedChainId ? _cachedDomainSeparator : _buildDomainSeparator();
    }

    function _buildDomainSeparator() private view returns (bytes32) {
        return keccak256(abi.encode(_DOMAIN_TYPEHASH, _NAME_HASH, _VERSION_HASH, block.chainid, address(this)));
    }

    function _hashTypedData(bytes32 structHash) private view returns (bytes32) {
        return keccak256(abi.encodePacked("\x19\x01", DOMAIN_SEPARATOR(), structHash));
    }

    function mintDigest(address player, uint8 relicType, bytes32 runId, uint64 deadline) public view returns (bytes32) {
        return _hashTypedData(keccak256(abi.encode(MINT_TYPEHASH, player, relicType, runId, deadline)));
    }

    function _trialDigest(TrialInput memory t) private view returns (bytes32) {
        return _hashTypedData(
            keccak256(
                abi.encode(
                    TRIAL_TYPEHASH, t.player, t.path, t.bossId, t.sealMask, t.chantHash, t.durationMs, t.runId, t.deadline
                )
            )
        );
    }

    /// @dev Minimal ECDSA recovery with malleability checks (low-s, v ∈ {27,28}).
    function _recover(bytes32 digest, bytes calldata sig) private pure returns (address signer) {
        if (sig.length != 65) revert InvalidSignature();
        bytes32 r;
        bytes32 s;
        uint8 v;
        assembly {
            r := calldataload(sig.offset)
            s := calldataload(add(sig.offset, 32))
            v := byte(0, calldataload(add(sig.offset, 64)))
        }
        if (v < 27) v += 27;
        if (v != 27 && v != 28) revert InvalidSignature();
        if (uint256(s) > _HALF_ORDER) revert InvalidSignature();
        signer = ecrecover(digest, v, r, s);
        if (signer == address(0)) revert InvalidSignature();
    }

    function _checkAttestation(bytes32 digest, bytes calldata sig, bytes32 runId, uint64 deadline) private {
        if (block.timestamp > deadline) revert AttestationExpired(deadline);
        if (consumedRun[runId]) revert RunAlreadyConsumed(runId);
        if (_recover(digest, sig) != issuer) revert InvalidSignature();
        consumedRun[runId] = true;
    }

    // ───────────────────────────── Relic minting ─────────────────────────────
    /// @notice Mint a soulbound relic for `player`. The game server attests that the player
    ///         spent earned Taba points. The relayer pays gas, so the player pays 0 KUB.
    function mintRelicWithAttestation(
        address player,
        uint8 relicType,
        bytes32 runId,
        uint64 deadline,
        bytes calldata sig
    ) external onlyRelayer whenNotPaused returns (uint256) {
        _checkMint(player, relicType, runId, deadline, sig);
        return _mintRelic(player, relicType, runId);
    }

    /// @notice Player self-submit: the connected wallet sends the server's attestation itself
    ///         (paying its own gas) instead of waiting on the sponsored relayer. Still 0 KUB price.
    function mintRelicSelf(uint8 relicType, bytes32 runId, uint64 deadline, bytes calldata sig)
        external
        whenNotPaused
        returns (uint256)
    {
        _checkMint(msg.sender, relicType, runId, deadline, sig);
        return _mintRelic(msg.sender, relicType, runId);
    }

    function _checkMint(address player, uint8 relicType, bytes32 runId, uint64 deadline, bytes calldata sig) private {
        if (player == address(0)) revert ZeroAddress();
        if (relicType >= RELIC_TYPE_COUNT) revert InvalidRelicType(relicType);
        if (relicTokenOf[player][relicType] != 0) revert RelicAlreadyOwned(player, relicType);
        _checkAttestation(mintDigest(player, relicType, runId, deadline), sig, runId, deadline);
    }

    function _mintRelic(address player, uint8 relicType, bytes32 runId) private returns (uint256 tokenId) {
        tokenId = _nextTokenId++;
        _ownerOf[tokenId] = player;
        unchecked {
            _balanceOf[player] += 1;
            totalSupply += 1;
        }
        relicTypeOf[tokenId] = relicType;
        relicTokenOf[player][relicType] = tokenId;

        emit Transfer(address(0), player, tokenId);
        emit Locked(tokenId);
        emit RelicMinted(player, tokenId, relicType, runId);
    }

    // ───────────────────────────── Trial inscriptions ─────────────────────────────
    /// @notice Record a finished trial on-chain. The seed is fully deterministic and contains no
    ///         randomness that affects rewards. It only drives the cosmetic yantra artwork.
    function inscribeTrial(
        address player,
        uint8 path,
        uint8 bossId,
        uint16 sealMask,
        bytes32 chantHash,
        uint32 durationMs,
        bytes32 runId,
        uint64 deadline,
        bytes calldata sig
    ) external onlyRelayer whenNotPaused returns (uint256, bytes32) {
        TrialInput memory t;
        t.player = player;
        t.path = path;
        t.bossId = bossId;
        t.sealMask = sealMask;
        t.chantHash = chantHash;
        t.durationMs = durationMs;
        t.runId = runId;
        t.deadline = deadline;
        return _inscribe(t, sig);
    }

    /// @notice Player self-submit: the connected wallet records its own trial (paying its own gas).
    ///         Purely cosmetic (yantra artwork). It grants no Taba and no relic, so it needs no attestation.
    function inscribeTrialSelf(
        uint8 path,
        uint8 bossId,
        uint16 sealMask,
        bytes32 chantHash,
        uint32 durationMs,
        bytes32 runId
    ) external whenNotPaused returns (uint256, bytes32) {
        if (path >= PATH_COUNT) revert InvalidPath(path);
        if (consumedRun[runId]) revert RunAlreadyConsumed(runId);
        consumedRun[runId] = true;
        TrialInput memory t;
        t.player = msg.sender;
        t.path = path;
        t.bossId = bossId;
        t.sealMask = sealMask;
        t.chantHash = chantHash;
        t.durationMs = durationMs;
        t.runId = runId;
        return _storeInscription(t);
    }

    function _inscribe(TrialInput memory t, bytes calldata sig) private returns (uint256, bytes32) {
        if (t.player == address(0)) revert ZeroAddress();
        if (t.path >= PATH_COUNT) revert InvalidPath(t.path);
        _checkAttestation(_trialDigest(t), sig, t.runId, t.deadline);
        return _storeInscription(t);
    }

    function _storeInscription(TrialInput memory t) private returns (uint256 inscriptionId, bytes32 seed) {
        seed = computeSeed(t.player, t.path, t.bossId, t.sealMask, t.chantHash, t.durationMs, t.runId);
        inscriptionId = ++inscriptionCount;
        _inscriptions[inscriptionId] = Inscription({
            player: t.player,
            path: t.path,
            bossId: t.bossId,
            sealMask: t.sealMask,
            durationMs: t.durationMs,
            inscribedAt: uint64(block.timestamp),
            chantHash: t.chantHash,
            runId: t.runId,
            seed: seed
        });
        _emitInscribed(inscriptionId, t, seed);
    }

    function _emitInscribed(uint256 inscriptionId, TrialInput memory t, bytes32 seed) private {
        emit TrialInscribed(
            inscriptionId, t.player, t.path, t.bossId, t.sealMask, t.chantHash, t.durationMs, t.runId, seed
        );
    }

    /// @notice Deterministic seed:
    ///         keccak256(abi.encode(chainid, this, player, path, bossId, sealMask, chantHash, durationMs, runId)).
    function computeSeed(
        address player,
        uint8 path,
        uint8 bossId,
        uint16 sealMask,
        bytes32 chantHash,
        uint32 durationMs,
        bytes32 runId
    ) public view returns (bytes32) {
        return keccak256(
            abi.encode(block.chainid, address(this), player, path, bossId, sealMask, chantHash, durationMs, runId)
        );
    }

    function getInscription(uint256 inscriptionId) external view returns (Inscription memory) {
        return _inscriptions[inscriptionId];
    }

    function inscriptionSVG(uint256 inscriptionId) external view returns (string memory) {
        Inscription storage ins = _inscriptions[inscriptionId];
        return renderYantraSVG(ins.seed, ins.path);
    }

    // ───────────────────────────── USDT in-game utility ─────────────────────────────
    /// @notice "Golden Altar Blessing": a one-time, fixed (+15% dmg, +10% crit, +20 MP, -5% voice
    ///         threshold) in-game buff bought with `usdtBlessingPrice` bridged USDT, paid to `treasury`.
    ///         The player must first `approve` this contract on the USDT token. No KUB is accepted,
    ///         and the outcome is fully deterministic (no randomness, no gacha).
    function unlockGoldenBlessing(bytes32 runId) external whenNotPaused {
        if (hasGoldenBlessing[msg.sender]) revert BlessingAlreadyUnlocked(msg.sender);
        if (consumedRun[runId]) revert RunAlreadyConsumed(runId);
        address token = usdtToken;
        if (token == address(0) || token.code.length == 0) revert UsdtNotConfigured();

        // Effects before the external call (checks-effects-interactions). A failed transfer reverts all of it.
        consumedRun[runId] = true;
        hasGoldenBlessing[msg.sender] = true;
        totalUsdtBlessings += 1;

        uint256 price = usdtBlessingPrice;
        if (price > 0) {
            // Tether-style tokens (incl. bridged USDT on KUB) return nothing from transferFrom,
            // so accept empty returndata or an ABI-encoded `true`.
            (bool ok, bytes memory ret) =
                token.call(abi.encodeWithSelector(_TRANSFER_FROM, msg.sender, treasury, price));
            if (!ok || (ret.length != 0 && (ret.length != 32 || !abi.decode(ret, (bool))))) {
                revert UsdtTransferFailed();
            }
        }
        emit GoldenBlessingUnlocked(msg.sender, price, runId);
    }

    // ───────────────────────────── Stats ─────────────────────────────
    function relicStats(uint8 relicType) public view returns (RelicStats memory) {
        if (relicType >= RELIC_TYPE_COUNT) revert InvalidRelicType(relicType);
        return _relicStats[relicType];
    }

    /// @notice Total bonuses across every relic the player owns. Soulbound relics are always equipped.
    function getPlayerRelicStats(address player) external view returns (RelicStats memory total) {
        for (uint8 i = 0; i < RELIC_TYPE_COUNT; i++) {
            if (relicTokenOf[player][i] == 0) continue;
            RelicStats storage s = _relicStats[i];
            total.dmgBps += s.dmgBps;
            total.critBps += s.critBps;
            total.defBps += s.defBps;
            total.mpBonus += s.mpBonus;
            total.shadowReductionBps += s.shadowReductionBps;
            total.voiceThresholdDeltaBps += s.voiceThresholdDeltaBps;
            total.mudraThresholdDeltaBps += s.mudraThresholdDeltaBps;
            total.atkBps += s.atkBps;
            total.summonBps += s.summonBps;
        }
        if (hasGoldenBlessing[player]) {
            total.dmgBps += 1500;
            total.critBps += 1000;
            total.mpBonus += 20;
            total.voiceThresholdDeltaBps -= 500;
        }
    }

    /// @notice Bitmask of owned relicTypes (bit i set = owns relicType i).
    function ownedRelicMask(address player) external view returns (uint8 mask) {
        for (uint8 i = 0; i < RELIC_TYPE_COUNT; i++) {
            if (relicTokenOf[player][i] != 0) mask |= uint8(1 << i);
        }
    }

    // ───────────────────────────── Yantra SVG (pure, geometric) ─────────────────────────────
    /// @notice Original geometric yantra artwork derived from `seed`. Contains no text or script glyphs.
    function renderYantraSVG(bytes32 seed, uint8 path) public pure returns (string memory) {
        uint256 rings = 2 + (uint8(seed[0]) % 3);
        uint256 petals = _petals(uint8(seed[1]));
        uint256 offset = uint8(seed[2]) % 24;
        uint256 dot = 3 + (uint8(seed[3]) % 5);
        uint256 core = 12 + (uint8(seed[4]) % 20);
        uint256 dash = 4 + (uint8(seed[5]) % 12);
        string memory color = _pathColor(path);
        uint256 step = 24 / petals;

        string memory out = string.concat(
            '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400" width="400" height="400">',
            '<rect width="400" height="400" fill="#0F0F23"/>',
            '<g fill="none" stroke="',
            color,
            '" stroke-width="2" stroke-linejoin="round">',
            '<rect x="24" y="24" width="352" height="352"/>',
            '<rect x="40" y="40" width="320" height="320" stroke-dasharray="',
            _toString(dash),
            ' 6"/>'
        );
        for (uint256 i = 0; i < rings; i++) {
            out = string.concat(out, '<circle cx="200" cy="200" r="', _toString(150 - i * 18), '"/>');
        }
        out = string.concat(
            out,
            '<polygon points="',
            _polygonPoints(offset, step, petals),
            '"/><polygon points="',
            _polygonPoints(offset + step / 2, step, petals),
            '" opacity="0.6"/><path d="',
            _spokes(offset, step, petals),
            '"/></g><g fill="',
            color,
            '">'
        );
        for (uint256 i = 0; i < petals; i++) {
            uint256 k = (offset + i * step) % 24;
            out = string.concat(
                out,
                '<circle cx="',
                _toString(_ringX(k)),
                '" cy="',
                _toString(_ringY(k)),
                '" r="',
                _toString(dot),
                '"/>'
            );
        }
        return string.concat(out, '<circle cx="200" cy="200" r="', _toString(core), '"/></g></svg>');
    }

    function _petals(uint8 b) private pure returns (uint256) {
        uint8 m = b % 4;
        if (m == 0) return 4;
        if (m == 1) return 6;
        if (m == 2) return 8;
        return 12;
    }

    function _pathColor(uint8 path) private pure returns (string memory) {
        uint8 m = path % PATH_COUNT;
        if (m == 0) return "#A78BFA";
        if (m == 1) return "#F43F5E";
        if (m == 2) return "#FBBF24";
        return "#22D3EE";
    }

    function _ringX(uint256 k) private pure returns (uint256) {
        return 80 + uint256(uint8(_RING_X[k % 24]));
    }

    function _ringY(uint256 k) private pure returns (uint256) {
        return 80 + uint256(uint8(_RING_X[(k + 18) % 24]));
    }

    function _polygonPoints(uint256 offset, uint256 step, uint256 count) private pure returns (string memory pts) {
        for (uint256 i = 0; i < count; i++) {
            uint256 k = (offset + i * step) % 24;
            pts = string.concat(pts, i == 0 ? "" : " ", _toString(_ringX(k)), ",", _toString(_ringY(k)));
        }
    }

    function _spokes(uint256 offset, uint256 step, uint256 count) private pure returns (string memory d) {
        for (uint256 i = 0; i < count; i++) {
            uint256 k = (offset + i * step) % 24;
            d = string.concat(d, "M200 200L", _toString(_ringX(k)), " ", _toString(_ringY(k)));
        }
    }

    // ───────────────────────────── ERC-721 (soulbound) ─────────────────────────────
    function supportsInterface(bytes4 interfaceId) external pure returns (bool) {
        return interfaceId == 0x01ffc9a7 // ERC-165
            || interfaceId == 0x80ac58cd // ERC-721
            || interfaceId == 0x5b5e139f // ERC-721 Metadata
            || interfaceId == 0xb45a3c0e; // ERC-5192
    }

    /// @notice ERC-5192: every Saiyavet relic is permanently locked to its owner.
    function locked(uint256) external pure returns (bool) {
        return true;
    }

    function balanceOf(address account) external view returns (uint256) {
        if (account == address(0)) revert ZeroAddress();
        return _balanceOf[account];
    }

    function ownerOf(uint256 tokenId) public view returns (address holder) {
        holder = _ownerOf[tokenId];
        if (holder == address(0)) revert NonexistentToken(tokenId);
    }

    function getApproved(uint256 tokenId) external view returns (address) {
        ownerOf(tokenId);
        return address(0);
    }

    function isApprovedForAll(address, address) external pure returns (bool) {
        return false;
    }

    function approve(address, uint256) external pure {
        revert Soulbound();
    }

    function setApprovalForAll(address, bool) external pure {
        revert Soulbound();
    }

    function transferFrom(address, address, uint256) external pure {
        revert Soulbound();
    }

    function safeTransferFrom(address, address, uint256) external pure {
        revert Soulbound();
    }

    function safeTransferFrom(address, address, uint256, bytes calldata) external pure {
        revert Soulbound();
    }

    function tokenURI(uint256 tokenId) external view returns (string memory) {
        ownerOf(tokenId);
        uint8 relicType = relicTypeOf[tokenId];
        RelicStats memory s = _relicStats[relicType];
        string memory json = string.concat(
            '{"name":"',
            _relicName(relicType),
            " #",
            _toString(tokenId),
            '","description":"Soulbound SAIYAVET equipment relic, unlocked with in-game Taba points. Non-transferable, no monetary value.",',
            '"attributes":[{"trait_type":"relicType","value":',
            _toString(relicType),
            '},{"trait_type":"soulbound","value":"true"},',
            _statsJson(s),
            "]}"
        );
        return string.concat("data:application/json;base64,", _base64(bytes(json)));
    }

    function _statsJson(RelicStats memory s) private pure returns (string memory) {
        return string.concat(
            _attr("dmgBps", s.dmgBps, false),
            _attr("critBps", s.critBps, false),
            _attr("defBps", s.defBps, false),
            _attr("mpBonus", s.mpBonus, false),
            _attr("shadowReductionBps", s.shadowReductionBps, false),
            _attr("voiceThresholdDeltaBps", s.voiceThresholdDeltaBps, false),
            _attr("mudraThresholdDeltaBps", s.mudraThresholdDeltaBps, false),
            _attr("atkBps", s.atkBps, false),
            _attr("summonBps", s.summonBps, true)
        );
    }

    function _attr(string memory key, int32 value, bool last) private pure returns (string memory) {
        return string.concat(
            '{"trait_type":"', key, '","display_type":"number","value":', _toStringSigned(value), last ? "}" : "},"
        );
    }

    function _relicName(uint8 relicType) private pure returns (string memory) {
        if (relicType == 0) return "Meed Mor";
        if (relicType == 1) return "Takrud";
        if (relicType == 2) return "Luk Sakod";
        return "Khiao Suea";
    }

    // ───────────────────────────── Utils ─────────────────────────────
    function _toString(uint256 value) private pure returns (string memory) {
        if (value == 0) return "0";
        uint256 temp = value;
        uint256 digits;
        while (temp != 0) {
            digits++;
            temp /= 10;
        }
        bytes memory buffer = new bytes(digits);
        while (value != 0) {
            digits -= 1;
            buffer[digits] = bytes1(uint8(48 + (value % 10)));
            value /= 10;
        }
        return string(buffer);
    }

    function _toStringSigned(int32 value) private pure returns (string memory) {
        if (value >= 0) return _toString(uint256(uint32(value)));
        return string.concat("-", _toString(uint256(-int256(value))));
    }

    function _base64(bytes memory data) private pure returns (string memory) {
        if (data.length == 0) return "";
        bytes memory table = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
        bytes memory result = new bytes(4 * ((data.length + 2) / 3));
        uint256 j = 0;
        for (uint256 i = 0; i < data.length; i += 3) {
            uint256 a = uint8(data[i]);
            uint256 b = i + 1 < data.length ? uint8(data[i + 1]) : 0;
            uint256 c = i + 2 < data.length ? uint8(data[i + 2]) : 0;
            uint256 triple = (a << 16) | (b << 8) | c;
            result[j++] = table[(triple >> 18) & 63];
            result[j++] = table[(triple >> 12) & 63];
            result[j++] = i + 1 < data.length ? table[(triple >> 6) & 63] : bytes1("=");
            result[j++] = i + 2 < data.length ? table[triple & 63] : bytes1("=");
        }
        return string(result);
    }
}
