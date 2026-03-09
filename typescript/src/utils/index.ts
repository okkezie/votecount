import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import type { Block, ChainData, Transaction, Submission, Vote } from '../types';
import { BlockSchema } from '../types';  // value for Zod in validate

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

// Session ID for unique chain/keys files per node instance
let sessionId: string | null = null;

export function setSessionId(id: string): void {
  sessionId = id;
}

export function getSessionId(): string | null {
  return sessionId;
}

function getChainFile(): string {
  if (sessionId) {
    return path.join(DATA_DIR, `chain-${sessionId}.json`);
  }
  return path.join(DATA_DIR, 'chain.json');
}

// calculateHash: flexible for Block/Omit/v2 compat (accepts any for timestamp string/number)
export const calculateHash = (block: Block | Omit<Block, 'hash'> | any): string => {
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
  return hash.startsWith('000');  // PoW from v2/main
};

// isValidBlock: v2 + Zod + PoW/link (for blockchain internal)
export const isValidBlock = (block: Block, previousBlock: Block): boolean => {
  const parsed = BlockSchema.safeParse(block);
  if (!parsed.success) return false;
  // Calc hash ignoring hash field
  const hash = calculateHash({ ...block, hash: '' as any });
  if (hash !== block.hash) return false;
  if (!isValidHash(block.hash)) return false;  // except genesis handled outside
  if (block.previousHash !== previousBlock.hash) return false;
  if (block.index !== previousBlock.index + 1) return false;
  return true;
};

// isValidChain: v2 style loop + main's checks (full compat)
export const isValidChain = (chain: Block[]): boolean => {
  if (chain.length === 0) return true;
  // genesis check loose; ! safe post length check
  for (let i = 1; i < chain.length; i++) {
    if (!isValidBlock(chain[i]!, chain[i - 1]!)) {
      return false;
    }
  }
  return true;
};

// isChainValid: alias/export for main tests/utils.test compat
export function isChainValid(chain: Block[]): boolean {
  return isValidChain(chain);
}

// Persistence: ChainData in data/chain.json (task/v2 style; mkdir above)
// Migrate old root chain.json or array format for compat
export const loadChainData = (): ChainData => {
  const chainFile = getChainFile();
  // Migrate from old root location if exists
  const oldRootFile = path.join(process.cwd(), 'chain.json');
  if (fs.existsSync(oldRootFile) && !fs.existsSync(chainFile)) {
    try {
      console.log('Migrating old root chain.json to data/chain.json');
      fs.copyFileSync(oldRootFile, chainFile);
      // Optional: fs.unlinkSync(oldRootFile); keep for safety
    } catch (err) {
      console.warn('Root chain migrate failed:', err);
    }
  }
  if (fs.existsSync(chainFile)) {
    try {
      const data = JSON.parse(fs.readFileSync(chainFile, 'utf8'));
      // Migrate if old main format (array): wrap to ChainData
      if (Array.isArray(data)) {
        return {
          chain: data,
          pendingSubmissions: [],
          pendingVotes: [],
          nonceCounter: 0,
        };
      }
      return data as ChainData;
    } catch (error) {
      console.error('Error loading chain data, starting fresh:', error);
    }
  }
  // Fresh genesis via v2 style (number ts)
  return createGenesisChainData();
};

export const saveChainData = (data: ChainData): void => {
  try {
    fs.writeFileSync(getChainFile(), JSON.stringify(data, null, 2));
  } catch (error) {
    console.error('Error saving chain data:', error);
  }
};

// Compat wrappers for main tests/Blockchain (export loadChain returns chain arr)
export function loadChain(): Block[] {
  return loadChainData().chain;
}

export function saveChain(chain: Block[]): void {
  const data: ChainData = {
    chain,
    pendingSubmissions: [],
    pendingVotes: [],
    nonceCounter: 0,
  };
  saveChainData(data);
}

// Genesis for ChainData
function createGenesisChainData(): ChainData {
  const genesisTimestamp = Date.now();
  const genesis: Block = {
    index: 0,
    timestamp: genesisTimestamp,
    transactions: [],
    previousHash: '0',
    hash: calculateHash({ index: 0, timestamp: genesisTimestamp, transactions: [], previousHash: '0', nonce: 0 } as any),
    nonce: 0,
  };
  return { chain: [genesis], pendingSubmissions: [], pendingVotes: [], nonceCounter: 0 };
}

// Compat genesis creator if needed
function createGenesisBlock(): Block {
  return createGenesisChainData().chain[0]!;
}

// Generate unique ID (same both)
export function generateId(): string {
  return crypto.randomUUID();
}

// Get ISO timestamp (main compat for submittedAt/votedAt)
export function getTimestamp(): string {
  return new Date().toISOString();
}

// Proof-of-work mineBlock: main style + v2 (accepts Omit, returns full Block; PoW "000")
export function mineBlock(block: Omit<Block, 'hash'>): Block {
  let nonce = 0;
  let hash = '';
  // Use number ts; if string convert for calc compat
  const ts = typeof block.timestamp === 'string' ? Date.parse(block.timestamp) : block.timestamp;
  const blockBase = { ...block, timestamp: ts };
  while (!hash.startsWith('000')) {
    nonce++;
    const blockToHash = { ...blockBase, nonce };
    hash = calculateHash(blockToHash);
  }
  return { ...blockBase, nonce, hash } as Block;
}

// SimpleEventEmitter from v2 for events in SDK/Blockchain/P2P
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

// Other v2 helpers if needed (queues stub)
export const loadQueues = (): { submissions: Submission[]; votes: Vote[] } => {
  // Integrated in ChainData; stub for compat
  return { submissions: [], votes: [] };
};

