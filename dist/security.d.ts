import { Submission, Vote } from './types';
export declare class DeviceKeyManager {
    private keyPair;
    constructor();
    private loadOrGenerateKeys;
    getPublicKey(): string;
    signData(data: object): string;
    verifySignature(data: object, signature: string, publicKey: string): boolean;
    createSignedSubmission(unitId: string, data: any, nonce: number): Submission;
    createSignedVote(submissionId: string, value: number, nonce: number): Vote;
}
export declare const createHmacSignature: (data: string, secret: string) => string;
//# sourceMappingURL=security.d.ts.map