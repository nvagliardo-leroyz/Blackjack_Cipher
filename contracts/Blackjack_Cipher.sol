pragma solidity ^0.8.24;

import { FHE, euint32, ebool } from "@fhevm/solidity/lib/FHE.sol";
import { SepoliaConfig } from "@fhevm/solidity/config/ZamaConfig.sol";


contract BlackjackCipherFHE is SepoliaConfig {
    using FHE for euint32;
    using FHE for ebool;

    address public owner;
    mapping(address => bool) public isProvider;
    bool public paused;
    uint256 public cooldownSeconds;
    mapping(address => uint256) public lastSubmissionTime;
    mapping(address => uint256) public lastDecryptionRequestTime;

    struct PlayerState {
        euint32 encryptedHandTotal;
        bool isActive;
    }

    mapping(address => PlayerState) public playerStates;
    mapping(uint256 => address) public playerAddressByBatchId;
    mapping(uint256 => bool) public isBatchClosed;

    struct DecryptionContext {
        uint256 batchId;
        bytes32 stateHash;
        bool processed;
    }
    mapping(uint256 => DecryptionContext) public decryptionContexts;

    event OwnershipTransferred(address indexed previousOwner, address indexed newOwner);
    event ProviderAdded(address indexed provider);
    event ProviderRemoved(address indexed provider);
    event Paused(address account);
    event Unpaused(address account);
    event CooldownSecondsSet(uint256 oldCooldownSeconds, uint256 newCooldownSeconds);
    event BatchOpened(uint256 indexed batchId, address indexed player);
    event BatchClosed(uint256 indexed batchId);
    event PlayerHit(uint256 indexed batchId, address indexed player);
    event PlayerStand(uint256 indexed batchId, address indexed player);
    event DecryptionRequested(uint256 indexed requestId, uint256 indexed batchId);
    event DecryptionCompleted(uint256 indexed requestId, uint256 indexed batchId, uint32 finalScore, bool isBust);

    error NotOwner();
    error NotProvider();
    error PausedContract();
    error CooldownActive();
    error InvalidBatch();
    error PlayerNotActive();
    error ReplayDetected();
    error StateMismatch();
    error InvalidProof();
    error BatchAlreadyClosed();
    error BatchNotClosed();

    modifier onlyOwner() {
        if (msg.sender != owner) revert NotOwner();
        _;
    }

    modifier onlyProvider() {
        if (!isProvider[msg.sender]) revert NotProvider();
        _;
    }

    modifier whenNotPaused() {
        if (paused) revert PausedContract();
        _;
    }

    modifier checkCooldown(address user, mapping(address => uint256) storage cooldownMapping) {
        if (block.timestamp < cooldownMapping[user] + cooldownSeconds) {
            revert CooldownActive();
        }
        _;
    }

    constructor() {
        owner = msg.sender;
        isProvider[owner] = true;
        cooldownSeconds = 10; // Default cooldown
        emit ProviderAdded(owner);
    }

    function transferOwnership(address newOwner) public onlyOwner {
        address oldOwner = owner;
        owner = newOwner;
        emit OwnershipTransferred(oldOwner, newOwner);
    }

    function addProvider(address provider) public onlyOwner {
        if (!isProvider[provider]) {
            isProvider[provider] = true;
            emit ProviderAdded(provider);
        }
    }

    function removeProvider(address provider) public onlyOwner {
        if (isProvider[provider]) {
            isProvider[provider] = false;
            emit ProviderRemoved(provider);
        }
    }

    function pause() public onlyOwner whenNotPaused {
        paused = true;
        emit Paused(msg.sender);
    }

    function unpause() public onlyOwner {
        if (!paused) revert PausedContract(); // Revert if already unpaused
        paused = false;
        emit Unpaused(msg.sender);
    }

    function setCooldownSeconds(uint256 newCooldownSeconds) public onlyOwner {
        uint256 oldCooldownSeconds = cooldownSeconds;
        cooldownSeconds = newCooldownSeconds;
        emit CooldownSecondsSet(oldCooldownSeconds, newCooldownSeconds);
    }

    function openBatch() public whenNotPaused checkCooldown(msg.sender, lastSubmissionTime) returns (uint256 batchId) {
        batchId = block.timestamp; // Simple batch ID generation
        if (playerStates[msg.sender].isActive) revert PlayerNotActive(); // Player can only have one active game
        playerStates[msg.sender] = PlayerState({ encryptedHandTotal: FHE.asEuint32(0), isActive: true });
        playerAddressByBatchId[batchId] = msg.sender;
        isBatchClosed[batchId] = false;
        lastSubmissionTime[msg.sender] = block.timestamp;
        emit BatchOpened(batchId, msg.sender);
    }

    function closeBatch(uint256 batchId) public onlyProvider {
        if (!playerStates[playerAddressByBatchId[batchId]].isActive) revert InvalidBatch();
        if (isBatchClosed[batchId]) revert BatchAlreadyClosed();
        isBatchClosed[batchId] = true;
        emit BatchClosed(batchId);
    }

    function playerHit(uint256 batchId, euint32 encryptedCardValue) public onlyProvider {
        if (isBatchClosed[batchId]) revert BatchAlreadyClosed();
        address player = playerAddressByBatchId[batchId];
        if (!playerStates[player].isActive) revert PlayerNotActive();

        PlayerState storage state = playerStates[player];
        state.encryptedHandTotal = FHE.add(state.encryptedHandTotal, encryptedCardValue);
        emit PlayerHit(batchId, player);
    }

    function playerStand(uint256 batchId) public onlyProvider checkCooldown(playerAddressByBatchId[batchId], lastDecryptionRequestTime) {
        if (!isBatchClosed[batchId]) revert BatchNotClosed(); // Must be closed before standing
        address player = playerAddressByBatchId[batchId];
        if (!playerStates[player].isActive) revert PlayerNotActive();

        PlayerState storage state = playerStates[player];
        euint32 finalEncryptedScore = state.encryptedHandTotal;
        ebool isBustEncrypted = FHE.ge(finalEncryptedScore, FHE.asEuint32(22));

        bytes32[] memory cts = new bytes32[](2);
        cts[0] = FHE.toBytes32(finalEncryptedScore);
        cts[1] = FHE.toBytes32(isBustEncrypted);

        bytes32 stateHash = _hashCiphertexts(cts);
        uint256 requestId = FHE.requestDecryption(cts, this.myCallback.selector);
        decryptionContexts[requestId] = DecryptionContext({ batchId: batchId, stateHash: stateHash, processed: false });
        lastDecryptionRequestTime[player] = block.timestamp;
        emit DecryptionRequested(requestId, batchId);
    }

    function myCallback(uint256 requestId, bytes memory cleartexts, bytes memory proof) public {
        if (decryptionContexts[requestId].processed) revert ReplayDetected();
        DecryptionContext memory ctx = decryptionContexts[requestId];

        address player = playerAddressByBatchId[ctx.batchId];
        PlayerState storage state = playerStates[player];

        bytes32[] memory cts = new bytes32[](2);
        cts[0] = FHE.toBytes32(state.encryptedHandTotal);
        cts[1] = FHE.toBytes32(FHE.ge(state.encryptedHandTotal, FHE.asEuint32(22))); // Rebuild isBustEncrypted

        bytes32 currentHash = _hashCiphertexts(cts);
        if (currentHash != ctx.stateHash) revert StateMismatch();
        if (!FHE.checkSignatures(requestId, cleartexts, proof)) revert InvalidProof();

        (uint32 finalScore, bool isBust) = abi.decode(cleartexts, (uint32, bool));
        decryptionContexts[requestId].processed = true;
        state.isActive = false; // Mark player's game as finished

        emit DecryptionCompleted(requestId, ctx.batchId, finalScore, isBust);
    }

    function _hashCiphertexts(bytes32[] memory cts) internal pure returns (bytes32) {
        return keccak256(abi.encode(cts, address(this)));
    }
}