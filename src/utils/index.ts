import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import { Block } from '../types';

// Path for local blockchain storage
const CHAIN_FILE = path.join(__dirname, '../../chain.json');

// Utility: SHA-256 hash using crypto
export function calculateHash(block: Omit<Block, 'hash'>): string {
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
export function generateId(): string {
  return crypto.randomUUID();
}

// Get current timestamp ISO string
export function getTimestamp(): string {
  return new Date().toISOString();
}

// Proof-of-work: find nonce so hash starts with '000'
export function mineBlock(block: Omit<Block, 'hash'>): Block {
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
export function loadChain(): Block[] {
  if (fs.existsSync(CHAIN_FILE)) {
    try {
      const data = fs.readFileSync(CHAIN_FILE, 'utf8');
      return JSON.parse(data) as Block[];
    } catch (error) {
      console.error('Error loading chain, starting fresh:', error);
    }
  }
  return [createGenesisBlock()];
}

// Save chain to JSON file
export function saveChain(chain: Block[]): void {
  try {
    fs.writeFileSync(CHAIN_FILE, JSON.stringify(chain, null, 2));
  } catch (error) {
    console.error('Error saving chain:', error);
  }
}

// Create genesis block
function createGenesisBlock(): Block {
  const genesis: Omit<Block, 'hash'> = {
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
export function isChainValid(chain: Block[]): boolean {
  for (let i = 1; i < chain.length; i++) {
    const current = chain[i]!;
    const previous = chain[i - 1]!;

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
