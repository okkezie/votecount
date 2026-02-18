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
const fs = __importStar(require("fs"));
const path = __importStar(require("path"));
const index_1 = require("./index");
// Utils tests: cover all functions + execution paths (happy, edge, error)
describe('Utils', () => {
    const CHAIN_FILE = path.join(__dirname, '../../chain.json');
    beforeEach(() => {
        // Clean any test chain
        if (fs.existsSync(CHAIN_FILE)) {
            fs.unlinkSync(CHAIN_FILE);
        }
    });
    afterEach(() => {
        if (fs.existsSync(CHAIN_FILE)) {
            fs.unlinkSync(CHAIN_FILE);
        }
    });
    describe('calculateHash', () => {
        it('computes consistent SHA-256 hash for block data', () => {
            const blockData = {
                index: 1,
                timestamp: '2023-01-01T00:00:00.000Z',
                transactions: [],
                previousHash: '0',
                nonce: 0,
            };
            const hash1 = (0, index_1.calculateHash)(blockData);
            const hash2 = (0, index_1.calculateHash)(blockData);
            expect(hash1).toBe(hash2); // deterministic
            expect(hash1).toHaveLength(64); // SHA-256 hex
            expect(typeof hash1).toBe('string');
        });
    });
    describe('generateId', () => {
        it('generates unique UUID v4 IDs', () => {
            const id1 = (0, index_1.generateId)();
            const id2 = (0, index_1.generateId)();
            expect(id1).not.toBe(id2);
            expect(id1).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i); // UUID v4
        });
    });
    describe('getTimestamp', () => {
        it('returns valid ISO timestamp', () => {
            const ts = (0, index_1.getTimestamp)();
            expect(ts).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
            expect(new Date(ts).getTime()).not.toBeNaN();
        });
    });
    describe('mineBlock', () => {
        it('mines block with hash starting "000" (light PoW)', () => {
            const blockData = {
                index: 1,
                timestamp: '2023-01-01T00:00:00.000Z',
                transactions: [],
                previousHash: '0',
                nonce: 0,
            };
            const mined = (0, index_1.mineBlock)(blockData);
            expect(mined.hash).toMatch(/^000/);
            expect(mined.nonce).toBeGreaterThan(0);
            expect(mined.hash).toHaveLength(64);
            // Verify hash matches data
            expect(mined.hash).toBe((0, index_1.calculateHash)({ ...mined, hash: '' })); // omit hash for calc
        });
        it('handles blocks with transactions', () => {
            const blockData = {
                index: 1,
                timestamp: (0, index_1.getTimestamp)(),
                transactions: [{ type: 'test', data: { foo: 'bar' } }],
                previousHash: 'prevhash',
                nonce: 0,
            };
            const mined = (0, index_1.mineBlock)(blockData);
            expect(mined.hash.startsWith('000')).toBe(true);
        });
    });
    describe('loadChain / saveChain / createGenesisBlock', () => {
        it('loads genesis block on fresh start (no file)', () => {
            const chain = (0, index_1.loadChain)();
            expect(chain).toHaveLength(1);
            expect(chain[0].index).toBe(0);
            expect(chain[0].previousHash).toBe('0');
            expect(chain[0].transactions).toEqual([]);
            expect(chain[0].hash).toBeDefined();
            // Genesis may not start with 000 (per impl)
        });
        it('persists and loads chain from JSON file', () => {
            const mockChain = [
                {
                    index: 0,
                    timestamp: '2023-01-01T00:00:00.000Z',
                    transactions: [],
                    previousHash: '0',
                    nonce: 0,
                    hash: 'hash0',
                },
            ];
            (0, index_1.saveChain)(mockChain);
            const loaded = (0, index_1.loadChain)();
            expect(loaded).toEqual(mockChain);
            expect(fs.existsSync(CHAIN_FILE)).toBe(true);
        });
        it('handles corrupt chain file gracefully (falls back to genesis)', () => {
            fs.writeFileSync(CHAIN_FILE, 'invalid json');
            // Expect console.error log (intentional in catch)
            const consoleSpy = jest.spyOn(console, 'error').mockImplementation(() => { });
            const chain = (0, index_1.loadChain)();
            expect(chain).toHaveLength(1); // genesis
            expect(chain[0].index).toBe(0);
            expect(consoleSpy).toHaveBeenCalledWith(expect.stringContaining('Error loading chain'), expect.any(Error));
            consoleSpy.mockRestore();
        });
    });
    describe('isChainValid', () => {
        it('validates valid chain (genesis + mined blocks)', () => {
            const genesis = (0, index_1.loadChain)()[0];
            const blockData1 = {
                index: 1,
                timestamp: (0, index_1.getTimestamp)(),
                transactions: [],
                previousHash: genesis.hash,
                nonce: 0,
            };
            const block1 = (0, index_1.mineBlock)(blockData1);
            const chain = [genesis, block1];
            expect((0, index_1.isChainValid)(chain)).toBe(true);
        });
        it('detects invalid hash', () => {
            const genesis = (0, index_1.loadChain)()[0];
            const invalidBlock = {
                index: 1,
                timestamp: (0, index_1.getTimestamp)(),
                transactions: [],
                previousHash: genesis.hash,
                nonce: 0,
                hash: 'invalidhash', // tampered
            };
            expect((0, index_1.isChainValid)([genesis, invalidBlock])).toBe(false);
        });
        it('detects broken chain link (bad previousHash)', () => {
            const genesis = (0, index_1.loadChain)()[0];
            const blockData1 = {
                index: 1,
                timestamp: (0, index_1.getTimestamp)(),
                transactions: [],
                previousHash: 'wrongprev', // broken
                nonce: 0,
            };
            const block1 = (0, index_1.mineBlock)(blockData1);
            expect((0, index_1.isChainValid)([genesis, block1])).toBe(false);
        });
        it('detects PoW failure (non-000 hash, non-genesis)', () => {
            const genesis = (0, index_1.loadChain)()[0];
            const blockData1 = {
                index: 1,
                timestamp: (0, index_1.getTimestamp)(),
                transactions: [],
                previousHash: genesis.hash,
                nonce: 0,
            };
            const block1 = (0, index_1.mineBlock)(blockData1);
            block1.hash = '123abc...'; // tamper PoW
            expect((0, index_1.isChainValid)([genesis, block1])).toBe(false);
        });
        it('validates genesis-only chain', () => {
            const chain = (0, index_1.loadChain)();
            expect((0, index_1.isChainValid)(chain)).toBe(true);
        });
        it('handles empty chain edge (though not expected)', () => {
            expect((0, index_1.isChainValid)([])).toBe(true); // loop skips
        });
    });
});
//# sourceMappingURL=index.test.js.map