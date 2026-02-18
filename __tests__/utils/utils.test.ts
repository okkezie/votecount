import * as fs from 'fs';
import * as path from 'path';
import {
  calculateHash,
  generateId,
  getTimestamp,
  mineBlock,
  loadChain,
  saveChain,
  isChainValid,
} from '../../src/utils/index';  // src/ after move to __tests__/utils/
import { Block } from '../../src/types';  // for typing

// Utils tests: cover all functions + execution paths (happy, edge, error)
// Adapted for test move , data/chain.json persist
describe('Utils', () => {
  const CHAIN_FILE = path.join(__dirname, '../../data/chain.json');  // task: data/ dir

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
      const hash1 = calculateHash(blockData);
      const hash2 = calculateHash(blockData);
      expect(hash1).toBe(hash2);  // deterministic
      expect(hash1).toHaveLength(64);  // SHA-256 hex
      expect(typeof hash1).toBe('string');
    });
  });

  describe('generateId', () => {
    it('generates unique UUID v4 IDs', () => {
      const id1 = generateId();
      const id2 = generateId();
      expect(id1).not.toBe(id2);
      expect(id1).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);  // UUID v4
    });
  });

  describe('getTimestamp', () => {
    it('returns valid ISO timestamp', () => {
      const ts = getTimestamp();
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
      const mined = mineBlock(blockData);
      expect(mined.hash).toMatch(/^000/);
      expect(mined.nonce).toBeGreaterThan(0);
      expect(mined.hash).toHaveLength(64);
      // Verify hash matches data
      expect(mined.hash).toBe(calculateHash({ ...mined, hash: '' as any }));  // omit hash for calc
    });

    it('handles blocks with transactions', () => {
      const blockData = {
        index: 1,
        timestamp: getTimestamp(),
        transactions: [{ type: 'test', data: { foo: 'bar' } } as any],  // test tx, not full Transaction
        previousHash: 'prevhash',
        nonce: 0,
      };
      const mined = mineBlock(blockData);
      expect(mined.hash.startsWith('000')).toBe(true);
    });
  });

  describe('loadChain / saveChain / createGenesisBlock', () => {
    it('loads genesis block on fresh start (no file)', () => {
      const chain = loadChain();
      expect(chain).toHaveLength(1);
      expect(chain[0].index).toBe(0);
      expect(chain[0].previousHash).toBe('0');
      expect(chain[0].transactions).toEqual([]);
      expect(chain[0].hash).toBeDefined();
      // Genesis may not start with 000 (per impl)
    });

    it('persists and loads chain from JSON file', () => {
      const mockChain: Block[] = [
        {
          index: 0,
          timestamp: '2023-01-01T00:00:00.000Z',
          transactions: [],
          previousHash: '0',
          nonce: 0,
          hash: 'hash0',
        },
      ];
      saveChain(mockChain);
      const loaded = loadChain();
      expect(loaded).toEqual(mockChain);
      expect(fs.existsSync(CHAIN_FILE)).toBe(true);
    });

    it('handles corrupt chain file gracefully (falls back to genesis)', () => {
      fs.writeFileSync(CHAIN_FILE, 'invalid json');
      // Expect console.error log (intentional in catch)
      const consoleSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
      const chain = loadChain();
      expect(chain).toHaveLength(1);  // genesis
      expect(chain[0].index).toBe(0);
      expect(consoleSpy).toHaveBeenCalledWith(
        expect.stringContaining('Error loading chain'),
        expect.any(Error)
      );
      consoleSpy.mockRestore();
    });
  });

  describe('isChainValid', () => {
    it('validates valid chain (genesis + mined blocks)', () => {
      const genesis = loadChain()[0];
      const blockData1 = {
        index: 1,
        timestamp: getTimestamp(),
        transactions: [],
        previousHash: genesis.hash,
        nonce: 0,
      };
      const block1 = mineBlock(blockData1);
      const chain = [genesis, block1];
      expect(isChainValid(chain)).toBe(true);
    });

    it('detects invalid hash', () => {
      const genesis = loadChain()[0];
      const invalidBlock: Block = {
        index: 1,
        timestamp: getTimestamp(),
        transactions: [],
        previousHash: genesis.hash,
        nonce: 0,
        hash: 'invalidhash',  // tampered
      };
      expect(isChainValid([genesis, invalidBlock])).toBe(false);
    });

    it('detects broken chain link (bad previousHash)', () => {
      const genesis = loadChain()[0];
      const blockData1 = {
        index: 1,
        timestamp: getTimestamp(),
        transactions: [],
        previousHash: 'wrongprev',  // broken
        nonce: 0,
      };
      const block1 = mineBlock(blockData1);
      expect(isChainValid([genesis, block1])).toBe(false);
    });

    it('detects PoW failure (non-000 hash, non-genesis)', () => {
      const genesis = loadChain()[0];
      const blockData1 = {
        index: 1,
        timestamp: getTimestamp(),
        transactions: [],
        previousHash: genesis.hash,
        nonce: 0,
      };
      const block1 = mineBlock(blockData1);
      block1.hash = '123abc...';  // tamper PoW
      expect(isChainValid([genesis, block1])).toBe(false);
    });

    it('validates genesis-only chain', () => {
      const chain = loadChain();
      expect(isChainValid(chain)).toBe(true);
    });

    it('handles empty chain edge (though not expected)', () => {
      expect(isChainValid([])).toBe(true);  // loop skips
    });
  });
});
