import { z } from 'zod';
export interface KeyPair {
    publicKey: string;
    privateKey: string;
}
export interface Submission {
    id: string;
    unitId: string;
    data: any;
    timestamp: number;
    signature: string;
    nonce: number;
    publicKey: string;
}
export interface Vote {
    id: string;
    submissionId: string;
    value: number;
    timestamp: number;
    signature: string;
    nonce: number;
    publicKey: string;
}
export type Transaction = Submission | Vote;
export interface Block {
    index: number;
    timestamp: number;
    transactions: Transaction[];
    previousHash: string;
    hash: string;
    nonce: number;
}
export interface ChainData {
    chain: Block[];
    pendingSubmissions: Submission[];
    pendingVotes: Vote[];
    nonceCounter: number;
}
export interface ResultSummary {
    submissions: (Submission & {
        netScore?: number;
        verified?: boolean;
    })[];
    votes: Vote[];
    verified: boolean;
    netScore: number;
    aggregatedResult: any;
}
export declare const SubmissionSchema: z.ZodObject<{
    id: z.ZodString;
    unitId: z.ZodString;
    data: z.ZodAny;
    timestamp: z.ZodNumber;
    signature: z.ZodString;
    nonce: z.ZodNumber;
    publicKey: z.ZodString;
}, z.core.$strip>;
export declare const VoteSchema: z.ZodObject<{
    id: z.ZodString;
    submissionId: z.ZodString;
    value: z.ZodNumber;
    timestamp: z.ZodNumber;
    signature: z.ZodString;
    nonce: z.ZodNumber;
    publicKey: z.ZodString;
}, z.core.$strip>;
export declare const BlockSchema: z.ZodObject<{
    index: z.ZodNumber;
    timestamp: z.ZodNumber;
    transactions: z.ZodArray<z.ZodUnion<readonly [z.ZodObject<{
        id: z.ZodString;
        unitId: z.ZodString;
        data: z.ZodAny;
        timestamp: z.ZodNumber;
        signature: z.ZodString;
        nonce: z.ZodNumber;
        publicKey: z.ZodString;
    }, z.core.$strip>, z.ZodObject<{
        id: z.ZodString;
        submissionId: z.ZodString;
        value: z.ZodNumber;
        timestamp: z.ZodNumber;
        signature: z.ZodString;
        nonce: z.ZodNumber;
        publicKey: z.ZodString;
    }, z.core.$strip>]>>;
    previousHash: z.ZodString;
    hash: z.ZodString;
    nonce: z.ZodNumber;
}, z.core.$strip>;
export type VotingEvent = 'newBlock' | 'syncComplete' | 'error' | 'queueProcessed';
export interface VotingChainEvents {
    on(event: VotingEvent, listener: (...args: any[]) => void): void;
    emit(event: VotingEvent, ...args: any[]): void;
}
//# sourceMappingURL=types.d.ts.map