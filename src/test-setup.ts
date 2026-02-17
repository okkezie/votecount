import * as fs from 'fs';
import * as path from 'path';

// Test setup: ensure clean chain.json for isolated tests (before/after each)
const CHAIN_FILE = path.join(__dirname, '../chain.json');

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
