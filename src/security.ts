import * as crypto from 'crypto';
import { KeyPair, Submission, Vote } from './types';
import { generateId } from './utils';

// Security: device-generated keys (ECDSA), signatures, nonce for anti-replay/duplicates
// For React Native: use expo-crypto or react-native-get-random-values + crypto polyfill

export class DeviceKeyManager {
  private keyPair: KeyPair;
  private usedNonces: Set<number> = new Set();  // track for duplicate prevention (persist in keys.json)
  private nonceCounter: number = 0;

  constructor() {
    // Load or generate persistent device keys + nonce state
    this.keyPair = this.loadOrGenerateKeys();
  }

  private loadOrGenerateKeys(): KeyPair {
    const keyFile = require('path').join(require('fs').constants ? process.cwd() + '/data' : '', 'keys.json'); // simple
    try {
      if (require('fs').existsSync(keyFile)) {
        const loaded = JSON.parse(require('fs').readFileSync(keyFile, 'utf8'));
        // Load nonces/counter if present for persistence
        if (loaded.usedNonces) {
          this.usedNonces = new Set(loaded.usedNonces);
          this.nonceCounter = loaded.nonceCounter || 0;
        }
        return loaded.keyPair || loaded;  // compat
      }
    } catch {}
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
    const keyFile = require('path').join(require('fs').constants ? process.cwd() + '/data' : '', 'keys.json');
    try {
      const state = {
        keyPair: kp,
        usedNonces: Array.from(this.usedNonces),
        nonceCounter: this.nonceCounter,
      };
      require('fs').writeFileSync(keyFile, JSON.stringify(state));
    } catch {}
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

  // Check/validate nonce (for headers/API)
  isValidNonce(nonce: number): boolean {
    if (this.usedNonces.has(nonce)) {
      return false;  // duplicate
    }
    this.usedNonces.add(nonce);
    this.nonceCounter = Math.max(this.nonceCounter, nonce);
    this.saveKeyState(this.keyPair);
    return true;
  }

  // Normalize PEM key for header compare (strip ALL whitespace/newlines; ensures /device-key value == header)
  // Debug: full \s strip makes consistent non-empty base64+markers string for exact match (curl/endpoint/file)
  static normalizeKey(key: string): string {
    return (key || '').replace(/\s/g, '').trim();
  }

  normalizeKey(key: string): string {
    return DeviceKeyManager.normalizeKey(key);
  }

  // Sign transaction data with private key (ECDSA)
  signData(data: object): string {
    const sign = crypto.createSign('SHA256');
    sign.update(JSON.stringify(data));
    sign.end();
    return sign.sign(this.keyPair.privateKey, 'base64');
  }

  // Verify signature (for incoming from peers)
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

  // Create signed submission
  createSignedSubmission(unitId: string, data: any, nonce: number): Submission {
    const baseData = { unitId, data, timestamp: Date.now(), nonce, publicKey: this.getPublicKey() };
    const signature = this.signData(baseData);
    return {
      id: generateId(),
      unitId,
      data,
      timestamp: baseData.timestamp,
      signature,
      nonce,
      publicKey: this.getPublicKey(),
    };
  }

  // Create signed vote
  createSignedVote(submissionId: string, value: number, nonce: number): Vote {
    const baseData = { submissionId, value, timestamp: Date.now(), nonce, publicKey: this.getPublicKey() };
    const signature = this.signData(baseData);
    return {
      id: generateId(),
      submissionId,
      value,
      timestamp: baseData.timestamp,
      signature,
      nonce,
      publicKey: this.getPublicKey(),
    };
  }
}

// HMAC alternative for simpler (if ECDSA heavy for mobile): but use ECDSA as specified
export const createHmacSignature = (data: string, secret: string): string => {
  return crypto.createHmac('sha256', secret).update(data).digest('hex');
};
