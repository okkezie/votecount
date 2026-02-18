import * as fs from 'fs';
import * as path from 'path';

// Test setup: ensure clean data/chain.json for isolated tests (before/after each; task data/ dir)
const DATA_DIR = path.join(__dirname, '../data');
const CHAIN_FILE = path.join(DATA_DIR, 'chain.json');

beforeEach(() => {
  if (fs.existsSync(CHAIN_FILE)) {
    fs.unlinkSync(CHAIN_FILE);
  }
});

afterEach(() => {
  if (fs.existsSync(CHAIN_FILE)) {
    fs.unlinkSync(CHAIN_FILE);
  }
});

// Global timeout for tests (PoW + async)
jest.setTimeout(10000);
