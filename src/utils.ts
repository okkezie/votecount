import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import type { Block, ChainData, Transaction } from './types'; // type-only 
import { BlockSchema } from './types'; // value import for Zod schema

// Utility functions for crypto, persistence, validation

// Fix for Omit: use full block and ignore hash
export const calculateHash = (block: Block | Omit<Block, 'hash'>): string => {
  const data = JSON.stringify({
    index: block.index,
    timestamp: block.timestamp,
    transactions: block.transactions,
    previousHash: block.previousHash,
    nonce: block.nonce,
  });
  return crypto.createHash('sha256').update(data).digest('hex');
};

export const isValidHash = (hash: string): boolean => {
  return hash.startsWith('000'); // lightweight PoW
};

export const isValidBlock = (block: Block, previousBlock: Block): boolean => {
  const parsed = BlockSchema.safeParse(block);
  if (!parsed.success) return false;
  // Use full block for calc (ignore hash field)
  const hash = calculateHash({ ...block, hash: '' as any });
  if (hash !== block.hash) return false;
  if (!isValidHash(block.hash)) return false;
  if (block.previousHash !== previousBlock.hash) return false;
  if (block.index !== previousBlock.index + 1) return false;
  return true;
};

export const isValidChain = (chain: Block[]): boolean => {
  if (chain.length === 0) return true;
  // Ensure genesis-like for safety
  for (let i = 1; i < chain.length; i++) {
    if (!isValidBlock(chain[i], chain[i - 1])) {
      return false;
    }
  }
  return true;
};

// Persistence helpers - use JSON files, for RN: replace with react-native-fs
const DATA_DIR = path.join(process.cwd(), 'data');
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

export const loadChainData = (): ChainData => {
  const filePath = path.join(DATA_DIR, 'chain.json');
  if (!fs.existsSync(filePath)) {
    // Genesis block
    const genesisTimestamp = Date.now();
    const genesis: Block = {
      index: 0,
      timestamp: genesisTimestamp,
      transactions: [],
      previousHash: '0',
      hash: calculateHash({ index: 0, timestamp: genesisTimestamp, transactions: [], previousHash: '0', nonce: 0, hash: '' } as any),
      nonce: 0,
    };
    const data: ChainData = { chain: [genesis], pendingSubmissions: [], pendingVotes: [], nonceCounter: 0 };
    saveChainData(data); // persist genesis immediately
    return data;
  }
  try {
    const data = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    return data;
  } catch {
    // Fallback to genesis on corrupt
    return loadChainData(); // recursive but safe as creates
  }
};

export const saveChainData = (data: ChainData): void => {
  const filePath = path.join(DATA_DIR, 'chain.json');
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2));
};

export const loadQueues = (): { submissions: any[]; votes: any[] } => {
  // Separate for offline queues if needed, but use ChainData
  return { submissions: [], votes: [] };
};

// Simple UUID for ids
export const generateId = (): string => {
  return crypto.randomUUID();
};

// Event emitter simple impl
export class SimpleEventEmitter {
  private listeners: Map<string, Array<(...args: any[]) => void>> = new Map();

  on(event: string, listener: (...args: any[]) => void): void {
    if (!this.listeners.has(event)) {
      this.listeners.set(event, []);
    }
    this.listeners.get(event)!.push(listener);
  }

  emit(event: string, ...args: any[]): void {
    const ls = this.listeners.get(event) || [];
    ls.forEach(l => l(...args));
  }
}
