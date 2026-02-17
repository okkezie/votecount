"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.calculateHash = calculateHash;
exports.generateId = generateId;
exports.getTimestamp = getTimestamp;
exports.mineBlock = mineBlock;
exports.loadChain = loadChain;
exports.saveChain = saveChain;
exports.isChainValid = isChainValid;
const crypto = __importStar(require("crypto"));
const fs = __importStar(require("fs"));
const path = __importStar(require("path"));
// Path for local blockchain storage
const CHAIN_FILE = path.join(__dirname, '../../chain.json');
// Utility: SHA-256 hash using crypto
function calculateHash(block) {
    const data = JSON.stringify({
        index: block.index,
        timestamp: block.timestamp,
        transactions: block.transactions,
        previousHash: block.previousHash,
        nonce: block.nonce,
    });
    return crypto.createHash('sha256').update(data).digest('hex');
}
// Generate unique ID using crypto
function generateId() {
    return crypto.randomUUID();
}
// Get current timestamp ISO string
function getTimestamp() {
    return new Date().toISOString();
}
// Proof-of-work: find nonce so hash starts with '000'
function mineBlock(block) {
    let nonce = 0;
    let hash = '';
    while (!hash.startsWith('000')) {
        nonce++;
        const blockToHash = { ...block, nonce };
        hash = calculateHash(blockToHash);
    }
    return { ...block, nonce, hash };
}
// Persistence: load chain from JSON file or return genesis
function loadChain() {
    if (fs.existsSync(CHAIN_FILE)) {
        try {
            const data = fs.readFileSync(CHAIN_FILE, 'utf8');
            return JSON.parse(data);
        }
        catch (error) {
            console.error('Error loading chain, starting fresh:', error);
        }
    }
    return [createGenesisBlock()];
}
// Save chain to JSON file
function saveChain(chain) {
    try {
        fs.writeFileSync(CHAIN_FILE, JSON.stringify(chain, null, 2));
    }
    catch (error) {
        console.error('Error saving chain:', error);
    }
}
// Create genesis block
function createGenesisBlock() {
    const genesis = {
        index: 0,
        timestamp: getTimestamp(),
        transactions: [],
        previousHash: '0',
        nonce: 0,
    };
    return { ...genesis, hash: calculateHash(genesis) }; // Note: may not start with 000, but ok for genesis
}
// Validate chain integrity (simple)
// Note: with noUncheckedIndexedAccess: true, use ! assertions (safe in this loop)
function isChainValid(chain) {
    for (let i = 1; i < chain.length; i++) {
        const current = chain[i];
        const previous = chain[i - 1];
        // Recalculate hash
        const recalculatedHash = calculateHash({
            index: current.index,
            timestamp: current.timestamp,
            transactions: current.transactions,
            previousHash: current.previousHash,
            nonce: current.nonce,
        });
        if (current.hash !== recalculatedHash) {
            return false;
        }
        // Check hash starts with 000 (except genesis)
        if (i > 0 && !current.hash.startsWith('000')) {
            return false;
        }
        // Check chain link
        if (current.previousHash !== previous.hash) {
            return false;
        }
    }
    return true;
}
//# sourceMappingURL=index.js.map