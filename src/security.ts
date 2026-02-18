import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import { KeyPair, Submission, Vote } from './types';
import { generateId, getTimestamp } from './utils';
import type { SubmissionBodySchema, VoteBodySchema } from './types';  // for infer in create
import { z } from 'zod';  // for type

// Security: device-generated keys (ECDSA), signatures, nonce for anti-replay/duplicates
// Adapted: use x-device-key for auth/identity (replaces voterId/submitterId in validations/dupes)
// Persist keys.json at root; for RN: override with react-native-fs etc.
// Retain from v2 for SDK/offline/P2P sig verification

export class DeviceKeyManager {
  private keyPair: KeyPair;
  private usedNonces: Set<number> = new Set();  // track for duplicate prevention (persist in keys.json)
  private nonceCounter: number = 0;

  constructor() {
    // Load or generate persistent device keys + nonce state
    this.keyPair = this.loadOrGenerateKeys();
  }

  private loadOrGenerateKeys(): KeyPair {
    // Persist in data/keys.json (task/v2); mkdir handled in utils but ensure here
    const DATA_DIR = path.join(process.cwd(), 'data');
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    // Migrate old root keys.json
    const oldRootFile = path.join(process.cwd(), 'keys.json');
    const keyFile = path.join(DATA_DIR, 'keys.json');
    if (fs.existsSync(oldRootFile) && !fs.existsSync(keyFile)) {
      try {
        console.log('Migrating old root keys.json to data/keys.json');
        fs.copyFileSync(oldRootFile, keyFile);
      } catch (err) {
        console.warn('Root keys migrate failed:', err);
      }
    }
    try {
      if (fs.existsSync(keyFile)) {
        const loaded = JSON.parse(fs.readFileSync(keyFile, 'utf8'));
        // Load nonces/counter if present for persistence
        if (loaded.usedNonces) {
          this.usedNonces = new Set(loaded.usedNonces);
          this.nonceCounter = loaded.nonceCounter || 0;
        }
        return loaded.keyPair || loaded;  // compat
      }
    } catch (err) {
      console.warn('No existing data/keys.json, generating new device keypair');
    }
    // Generate ECDSA keypair
    const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', {
      namedCurve: 'secp256k1',
      publicKeyEncoding: { type: 'spki', format: 'pem' },
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    });
    const kp: KeyPair = { publicKey, privateKey };
    this.saveKeyState(kp);
    return kp;
  }

  private saveKeyState(kp: KeyPair): void {
    const DATA_DIR = path.join(process.cwd(), 'data');
    const keyFile = path.join(DATA_DIR, 'keys.json');
    try {
      const state = {
        keyPair: kp,
        usedNonces: Array.from(this.usedNonces),
        nonceCounter: this.nonceCounter,
      };
      fs.writeFileSync(keyFile, JSON.stringify(state));
    } catch (err) {
      console.error('Failed to save key state:', err);
    }
  }

  getPublicKey(): string {
    return this.keyPair.publicKey;
  }

  // Generate unique nonce (incremental + timestamp for device-local anti-dupe)
  generateNonce(): number {
    this.nonceCounter++;
    const nonce = this.nonceCounter + Date.now();  // unique
    this.usedNonces.add(nonce);
    this.saveKeyState(this.keyPair);  // persist
    return nonce;
  }

  // Check/validate nonce (for headers/API; prevents dupes/replay)
  isValidNonce(nonce: number): boolean {
    if (this.usedNonces.has(nonce)) {
      return false;  // duplicate
    }
    this.usedNonces.add(nonce);
    this.nonceCounter = Math.max(this.nonceCounter, nonce);
    this.saveKeyState(this.keyPair);
    return true;
  }

  // Normalize PEM key for header compare (strip ALL whitespace/newlines; ensures header key == device)
  // Use for x-device-key validation (curl/endpoint quirks)
  static normalizeKey(key: string): string {
    return (key || '').replace(/\s/g, '').trim();
  }

  normalizeKey(key: string): string {
    return DeviceKeyManager.normalizeKey(key);
  }

  // Sign transaction data with private key (ECDSA); baseData includes key fields for tamper-proof
  signData(data: object): string {
    const sign = crypto.createSign('SHA256');
    sign.update(JSON.stringify(data));
    sign.end();
    return sign.sign(this.keyPair.privateKey, 'base64');
  }

  // Verify signature (for incoming from peers/P2P or API)
  verifySignature(data: object, signature: string, publicKey: string): boolean {
    try {
      const verify = crypto.createVerify('SHA256');
      verify.update(JSON.stringify(data));
      verify.end();
      return verify.verify(publicKey, signature, 'base64');
    } catch {
      return false;
    }
  }

  // Create signed Submission: adapt for main's rich election fields + v2 security
  // electionData: body from API (SubmissionBodySchema, no id/key); header provides x-device-key
  // Retains totals etc validations in blockchain layer
  createSignedSubmission(electionData: z.infer<typeof SubmissionBodySchema>, nonce: number): Submission {
    const timestamp = Date.now();
    const submittedAt = getTimestamp();
    const publicKey = this.getPublicKey();
    // baseData for sig: all fields except derived (robust against tampering; include election for main contract)
    const baseData = { 
      ...electionData, 
      timestamp, 
      nonce, 
      publicKey 
    };
    const signature = this.signData(baseData);
    return {
      id: generateId(),
      ...electionData,  // retain stateId, pollingUnitId etc
      timestamp,
      submittedAt,
      publicKey,  // from x-device-key
      signature,
      nonce,
    };
  }

  // Create signed Vote
  // submissionId/value from body; key/nonce from header
  createSignedVote(submissionId: string, value: number, nonce: number): Vote {
    const timestamp = Date.now();
    const votedAt = getTimestamp();
    const publicKey = this.getPublicKey();
    const baseData = { submissionId, value, timestamp, nonce, publicKey };
    const signature = this.signData(baseData);
    return {
      id: generateId(),
      submissionId,
      value,
      timestamp,
      votedAt,
      publicKey,  // from x-device-key
      signature,
      nonce,
    };
  }
}

// HMAC alt for simpler cases
export const createHmacSignature = (data: string, secret: string): string => {
  return crypto.createHmac('sha256', secret).update(data).digest('hex');
};
