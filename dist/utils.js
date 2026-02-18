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
exports.SimpleEventEmitter = exports.generateId = exports.loadQueues = exports.saveChainData = exports.loadChainData = exports.isValidChain = exports.isValidBlock = exports.isValidHash = exports.calculateHash = void 0;
const crypto = __importStar(require("crypto"));
const fs = __importStar(require("fs"));
const path = __importStar(require("path"));
const types_1 = require("./types"); // value import for Zod schema
// Utility functions for crypto, persistence, validation
// Fix for Omit: use full block and ignore hash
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
    return hash.startsWith('000'); // lightweight PoW
};
exports.isValidHash = isValidHash;
const isValidBlock = (block, previousBlock) => {
    const parsed = types_1.BlockSchema.safeParse(block);
    if (!parsed.success)
        return false;
    // Use full block for calc (ignore hash field)
    const hash = (0, exports.calculateHash)({ ...block, hash: '' });
    if (hash !== block.hash)
        return false;
    if (!(0, exports.isValidHash)(block.hash))
        return false;
    if (block.previousHash !== previousBlock.hash)
        return false;
    if (block.index !== previousBlock.index + 1)
        return false;
    return true;
};
exports.isValidBlock = isValidBlock;
const isValidChain = (chain) => {
    if (chain.length === 0)
        return true;
    // Ensure genesis-like for safety
    for (let i = 1; i < chain.length; i++) {
        if (!(0, exports.isValidBlock)(chain[i], chain[i - 1])) {
            return false;
        }
    }
    return true;
};
exports.isValidChain = isValidChain;
// Persistence helpers - use JSON files, for RN: replace with react-native-fs
const DATA_DIR = path.join(process.cwd(), 'data');
if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
}
const loadChainData = () => {
    const filePath = path.join(DATA_DIR, 'chain.json');
    if (!fs.existsSync(filePath)) {
        // Genesis block
        const genesisTimestamp = Date.now();
        const genesis = {
            index: 0,
            timestamp: genesisTimestamp,
            transactions: [],
            previousHash: '0',
            hash: (0, exports.calculateHash)({ index: 0, timestamp: genesisTimestamp, transactions: [], previousHash: '0', nonce: 0, hash: '' }),
            nonce: 0,
        };
        const data = { chain: [genesis], pendingSubmissions: [], pendingVotes: [], nonceCounter: 0 };
        (0, exports.saveChainData)(data); // persist genesis immediately
        return data;
    }
    try {
        const data = JSON.parse(fs.readFileSync(filePath, 'utf8'));
        return data;
    }
    catch {
        // Fallback to genesis on corrupt
        return (0, exports.loadChainData)(); // recursive but safe as creates
    }
};
exports.loadChainData = loadChainData;
const saveChainData = (data) => {
    const filePath = path.join(DATA_DIR, 'chain.json');
    fs.writeFileSync(filePath, JSON.stringify(data, null, 2));
};
exports.saveChainData = saveChainData;
const loadQueues = () => {
    // Separate for offline queues if needed, but use ChainData
    return { submissions: [], votes: [] };
};
exports.loadQueues = loadQueues;
// Simple UUID for ids
const generateId = () => {
    return crypto.randomUUID();
};
exports.generateId = generateId;
// Event emitter simple impl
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
//# sourceMappingURL=utils.js.map