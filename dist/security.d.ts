import { Submission, Vote } from './types';
export declare class DeviceKeyManager {
    private keyPair;
    private usedNonces;
    private nonceCounter;
    constructor();
    private loadOrGenerateKeys;
    private saveKeyState;
    getPublicKey(): string;
    generateNonce(): number;
    isValidNonce(nonce: number): boolean;
    static normalizeKey(key: string): string;
    normalizeKey(key: string): string;
    signData(data: object): string;
    verifySignature(data: object, signature: string, publicKey: string): boolean;
    createSignedSubmission(unitId: string, data: any, nonce: number): Submission;
    createSignedVote(submissionId: string, value: number, nonce: number): Vote;
}
export declare const createHmacSignature: (data: string, secret: string) => string;
//# sourceMappingURL=security.d.ts.map