import { z } from 'zod';
export interface KeyPair {
    publicKey: string;
    privateKey: string;
}
export interface Submission {
    id: string;
    stateId: string;
    pollingUnitId: string;
    electionId: string;
    office: string;
    partyVotes: {
        party: string;
        votes: number;
    }[];
    totalVotes: number;
    invalidVotes: number;
    timestamp: number;
    submittedAt: string;
    publicKey: string;
    signature: string;
    nonce: number;
}
export interface Vote {
    id: string;
    submissionId: string;
    value: number;
    timestamp: number;
    votedAt: string;
    publicKey: string;
    signature: string;
    nonce: number;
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
export interface ConsensusResult {
    submissions: (Submission & {
        netScore?: number;
        verified?: boolean;
    })[];
    votes: Vote[];
    consensusSubmission: Submission | null;
    verified: boolean;
    netScore: number;
    aggregatedResult: any;
}
export declare const SubmissionBodySchema: z.ZodObject<{
    stateId: z.ZodString;
    pollingUnitId: z.ZodString;
    electionId: z.ZodString;
    office: z.ZodString;
    partyVotes: z.ZodArray<z.ZodObject<{
        party: z.ZodString;
        votes: z.ZodNumber;
    }, z.core.$strip>>;
    totalVotes: z.ZodNumber;
    invalidVotes: z.ZodNumber;
}, z.core.$strip>;
export declare const VoteBodySchema: z.ZodObject<{
    submissionId: z.ZodString;
    value: z.ZodNumber;
}, z.core.$strip>;
export declare const PollingUnitIdSchema: z.ZodString;
export declare const SubmissionSchema: z.ZodObject<{
    id: z.ZodString;
    stateId: z.ZodString;
    pollingUnitId: z.ZodString;
    electionId: z.ZodString;
    office: z.ZodString;
    partyVotes: z.ZodArray<z.ZodObject<{
        party: z.ZodString;
        votes: z.ZodNumber;
    }, z.core.$strip>>;
    totalVotes: z.ZodNumber;
    invalidVotes: z.ZodNumber;
    timestamp: z.ZodNumber;
    submittedAt: z.ZodString;
    publicKey: z.ZodString;
    signature: z.ZodString;
    nonce: z.ZodNumber;
}, z.core.$strip>;
export declare const VoteSchema: z.ZodObject<{
    id: z.ZodString;
    submissionId: z.ZodString;
    value: z.ZodNumber;
    timestamp: z.ZodNumber;
    votedAt: z.ZodString;
    publicKey: z.ZodString;
    signature: z.ZodString;
    nonce: z.ZodNumber;
}, z.core.$strip>;
export declare const BlockSchema: z.ZodObject<{
    index: z.ZodNumber;
    timestamp: z.ZodNumber;
    transactions: z.ZodArray<z.ZodUnion<readonly [z.ZodObject<{
        id: z.ZodString;
        stateId: z.ZodString;
        pollingUnitId: z.ZodString;
        electionId: z.ZodString;
        office: z.ZodString;
        partyVotes: z.ZodArray<z.ZodObject<{
            party: z.ZodString;
            votes: z.ZodNumber;
        }, z.core.$strip>>;
        totalVotes: z.ZodNumber;
        invalidVotes: z.ZodNumber;
        timestamp: z.ZodNumber;
        submittedAt: z.ZodString;
        publicKey: z.ZodString;
        signature: z.ZodString;
        nonce: z.ZodNumber;
    }, z.core.$strip>, z.ZodObject<{
        id: z.ZodString;
        submissionId: z.ZodString;
        value: z.ZodNumber;
        timestamp: z.ZodNumber;
        votedAt: z.ZodString;
        publicKey: z.ZodString;
        signature: z.ZodString;
        nonce: z.ZodNumber;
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
//# sourceMappingURL=index.d.ts.map