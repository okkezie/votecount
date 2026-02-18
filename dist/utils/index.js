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
exports.loadQueues = exports.SimpleEventEmitter = exports.saveChainData = exports.loadChainData = exports.isValidChain = exports.isValidBlock = exports.isValidHash = exports.calculateHash = void 0;
exports.isChainValid = isChainValid;
exports.loadChain = loadChain;
exports.saveChain = saveChain;
exports.generateId = generateId;
exports.getTimestamp = getTimestamp;
exports.mineBlock = mineBlock;
const crypto = __importStar(require("crypto"));
const fs = __importStar(require("fs"));
const path = __importStar(require("path"));
const types_1 = require("../types"); // value for Zod in validate
// Merged utils: best from main (mineBlock, load/saveChain compat for tests, getTimestamp, isChainValid) + v2 (load/saveChainData for offline/ChainData, SimpleEventEmitter, isValidBlock etc, calculateHash flexible)
// - Persist: chain.json at root (main) wrapping ChainData (v2 offline/pending); no data/ dir for simplicity/optimal
// - Genesis: timestamp number (v2) but compat ISO string in tests via getTimestamp
// - Exports keep main names for test structure; internal use ChainData
// - Retain PoW "000", SHA hash, id, validate integrity
// Persist in data/ dir (v2 style + task; mkdir if needed; migrate from root for compat)
const DATA_DIR = path.join(process.cwd(), 'data');
if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
}
const CHAIN_FILE = path.join(DATA_DIR, 'chain.json');
// calculateHash: flexible for Block/Omit/v2 compat (accepts any for timestamp string/number)
const calculateHash = (block) => {
    const data = JSON.stringify({
        index: block.index,
        timestamp: block.timestamp,
        transactions: block.transactions,
        previousHash: block.previousHash,
        nonce: block.nonce,
    });
    return crypto.createHash('sha256').update(data).digest('hex');
};
exports.calculateHash = calculateHash;
const isValidHash = (hash) => {
    return hash.startsWith('000'); // PoW from v2/main
};
exports.isValidHash = isValidHash;
// isValidBlock: v2 + Zod + PoW/link (for blockchain internal)
const isValidBlock = (block, previousBlock) => {
    const parsed = types_1.BlockSchema.safeParse(block);
    if (!parsed.success)
        return false;
    // Calc hash ignoring hash field
    const hash = (0, exports.calculateHash)({ ...block, hash: '' });
    if (hash !== block.hash)
        return false;
    if (!(0, exports.isValidHash)(block.hash))
        return false; // except genesis handled outside
    if (block.previousHash !== previousBlock.hash)
        return false;
    if (block.index !== previousBlock.index + 1)
        return false;
    return true;
};
exports.isValidBlock = isValidBlock;
// isValidChain: v2 style loop + main's checks (full compat)
const isValidChain = (chain) => {
    if (chain.length === 0)
        return true;
    // genesis check loose; ! safe post length check
    for (let i = 1; i < chain.length; i++) {
        if (!(0, exports.isValidBlock)(chain[i], chain[i - 1])) {
            return false;
        }
    }
    return true;
};
exports.isValidChain = isValidChain;
// isChainValid: alias/export for main tests/utils.test compat
function isChainValid(chain) {
    return (0, exports.isValidChain)(chain);
}
// Persistence: ChainData in data/chain.json (task/v2 style; mkdir above)
// Migrate old root chain.json or array format for compat
const loadChainData = () => {
    // Migrate from old root location if exists
    const oldRootFile = path.join(process.cwd(), 'chain.json');
    if (fs.existsSync(oldRootFile) && !fs.existsSync(CHAIN_FILE)) {
        try {
            console.log('Migrating old root chain.json to data/chain.json');
            fs.copyFileSync(oldRootFile, CHAIN_FILE);
            // Optional: fs.unlinkSync(oldRootFile); keep for safety
        }
        catch (err) {
            console.warn('Root chain migrate failed:', err);
        }
    }
    if (fs.existsSync(CHAIN_FILE)) {
        try {
            const data = JSON.parse(fs.readFileSync(CHAIN_FILE, 'utf8'));
            // Migrate if old main format (array): wrap to ChainData
            if (Array.isArray(data)) {
                return {
                    chain: data,
                    pendingSubmissions: [],
                    pendingVotes: [],
                    nonceCounter: 0,
                };
            }
            return data;
        }
        catch (error) {
            console.error('Error loading chain data, starting fresh:', error);
        }
    }
    // Fresh genesis via v2 style (number ts)
    return createGenesisChainData();
};
exports.loadChainData = loadChainData;
const saveChainData = (data) => {
    try {
        fs.writeFileSync(CHAIN_FILE, JSON.stringify(data, null, 2));
    }
    catch (error) {
        console.error('Error saving chain data:', error);
    }
};
exports.saveChainData = saveChainData;
// Compat wrappers for main tests/Blockchain (export loadChain returns chain arr)
function loadChain() {
    return (0, exports.loadChainData)().chain;
}
function saveChain(chain) {
    const data = {
        chain,
        pendingSubmissions: [],
        pendingVotes: [],
        nonceCounter: 0,
    };
    (0, exports.saveChainData)(data);
}
// Genesis for ChainData
function createGenesisChainData() {
    const genesisTimestamp = Date.now();
    const genesis = {
        index: 0,
        timestamp: genesisTimestamp,
        transactions: [],
        previousHash: '0',
        hash: (0, exports.calculateHash)({ index: 0, timestamp: genesisTimestamp, transactions: [], previousHash: '0', nonce: 0 }),
        nonce: 0,
    };
    return { chain: [genesis], pendingSubmissions: [], pendingVotes: [], nonceCounter: 0 };
}
// Compat genesis creator if needed
function createGenesisBlock() {
    return createGenesisChainData().chain[0];
}
// Generate unique ID (same both)
function generateId() {
    return crypto.randomUUID();
}
// Get ISO timestamp (main compat for submittedAt/votedAt)
function getTimestamp() {
    return new Date().toISOString();
}
// Proof-of-work mineBlock: main style + v2 (accepts Omit, returns full Block; PoW "000")
function mineBlock(block) {
    let nonce = 0;
    let hash = '';
    // Use number ts; if string convert for calc compat
    const ts = typeof block.timestamp === 'string' ? Date.parse(block.timestamp) : block.timestamp;
    const blockBase = { ...block, timestamp: ts };
    while (!hash.startsWith('000')) {
        nonce++;
        const blockToHash = { ...blockBase, nonce };
        hash = (0, exports.calculateHash)(blockToHash);
    }
    return { ...blockBase, nonce, hash };
}
// SimpleEventEmitter from v2 for events in SDK/Blockchain/P2P
class SimpleEventEmitter {
    constructor() {
        this.listeners = new Map();
    }
    on(event, listener) {
        if (!this.listeners.has(event)) {
            this.listeners.set(event, []);
        }
        this.listeners.get(event).push(listener);
    }
    emit(event, ...args) {
        const ls = this.listeners.get(event) || [];
        ls.forEach(l => l(...args));
    }
}
exports.SimpleEventEmitter = SimpleEventEmitter;
// Other v2 helpers if needed (queues stub)
const loadQueues = () => {
    // Integrated in ChainData; stub for compat
    return { submissions: [], votes: [] };
};
exports.loadQueues = loadQueues;
//# sourceMappingURL=index.js.map