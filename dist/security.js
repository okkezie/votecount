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
exports.createHmacSignature = exports.DeviceKeyManager = void 0;
const crypto = __importStar(require("crypto"));
const utils_1 = require("./utils");
// Security: device-generated keys (ECDSA), signatures, nonce for anti-replay/duplicates
// For React Native: use expo-crypto or react-native-get-random-values + crypto polyfill
class DeviceKeyManager {
    constructor() {
        this.usedNonces = new Set(); // track for duplicate prevention (persist in keys.json)
        this.nonceCounter = 0;
        // Load or generate persistent device keys + nonce state
        this.keyPair = this.loadOrGenerateKeys();
    }
    loadOrGenerateKeys() {
        const keyFile = require('path').join(require('fs').constants ? process.cwd() + '/data' : '', 'keys.json'); // simple
        try {
            if (require('fs').existsSync(keyFile)) {
                const loaded = JSON.parse(require('fs').readFileSync(keyFile, 'utf8'));
                // Load nonces/counter if present for persistence
                if (loaded.usedNonces) {
                    this.usedNonces = new Set(loaded.usedNonces);
                    this.nonceCounter = loaded.nonceCounter || 0;
                }
                return loaded.keyPair || loaded; // compat
            }
        }
        catch { }
        // Generate ECDSA keypair
        const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', {
            namedCurve: 'secp256k1',
            publicKeyEncoding: { type: 'spki', format: 'pem' },
            privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
        });
        const kp = { publicKey, privateKey };
        this.saveKeyState(kp);
        return kp;
    }
    saveKeyState(kp) {
        const keyFile = require('path').join(require('fs').constants ? process.cwd() + '/data' : '', 'keys.json');
        try {
            const state = {
                keyPair: kp,
                usedNonces: Array.from(this.usedNonces),
                nonceCounter: this.nonceCounter,
            };
            require('fs').writeFileSync(keyFile, JSON.stringify(state));
        }
        catch { }
    }
    getPublicKey() {
        return this.keyPair.publicKey;
    }
    // Generate unique nonce (incremental + timestamp for device-local anti-dupe)
    generateNonce() {
        this.nonceCounter++;
        const nonce = this.nonceCounter + Date.now(); // unique
        this.usedNonces.add(nonce);
        this.saveKeyState(this.keyPair); // persist
        return nonce;
    }
    // Check/validate nonce (for headers/API)
    isValidNonce(nonce) {
        if (this.usedNonces.has(nonce)) {
            return false; // duplicate
        }
        this.usedNonces.add(nonce);
        this.nonceCounter = Math.max(this.nonceCounter, nonce);
        this.saveKeyState(this.keyPair);
        return true;
    }
    // Normalize PEM key for header compare (strip ALL whitespace/newlines; ensures /device-key value == header)
    // Debug: full \s strip makes consistent non-empty base64+markers string for exact match (curl/endpoint/file)
    static normalizeKey(key) {
        return (key || '').replace(/\s/g, '').trim();
    }
    normalizeKey(key) {
        return DeviceKeyManager.normalizeKey(key);
    }
    // Sign transaction data with private key (ECDSA)
    signData(data) {
        const sign = crypto.createSign('SHA256');
        sign.update(JSON.stringify(data));
        sign.end();
        return sign.sign(this.keyPair.privateKey, 'base64');
    }
    // Verify signature (for incoming from peers)
    verifySignature(data, signature, publicKey) {
        try {
            const verify = crypto.createVerify('SHA256');
            verify.update(JSON.stringify(data));
            verify.end();
            return verify.verify(publicKey, signature, 'base64');
        }
        catch {
            return false;
        }
    }
    // Create signed submission
    createSignedSubmission(unitId, data, nonce) {
        const baseData = { unitId, data, timestamp: Date.now(), nonce, publicKey: this.getPublicKey() };
        const signature = this.signData(baseData);
        return {
            id: (0, utils_1.generateId)(),
            unitId,
            data,
            timestamp: baseData.timestamp,
            signature,
            nonce,
            publicKey: this.getPublicKey(),
        };
    }
    // Create signed vote
    createSignedVote(submissionId, value, nonce) {
        const baseData = { submissionId, value, timestamp: Date.now(), nonce, publicKey: this.getPublicKey() };
        const signature = this.signData(baseData);
        return {
            id: (0, utils_1.generateId)(),
            submissionId,
            value,
            timestamp: baseData.timestamp,
            signature,
            nonce,
            publicKey: this.getPublicKey(),
        };
    }
}
exports.DeviceKeyManager = DeviceKeyManager;
// HMAC alternative for simpler (if ECDSA heavy for mobile): but use ECDSA as specified
const createHmacSignature = (data, secret) => {
    return crypto.createHmac('sha256', secret).update(data).digest('hex');
};
exports.createHmacSignature = createHmacSignature;
//# sourceMappingURL=security.js.map