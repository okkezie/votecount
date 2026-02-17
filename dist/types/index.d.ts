import { z } from 'zod';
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
    submitterId: string;
    submittedAt: string;
}
export interface Vote {
    id: string;
    submissionId: string;
    voterId: string;
    value: 1 | -1;
    votedAt: string;
}
export type Transaction = {
    type: 'submission';
    data: Submission;
} | {
    type: 'vote';
    data: Vote;
};
export interface Block {
    index: number;
    timestamp: string;
    transactions: Transaction[];
    previousHash: string;
    nonce: number;
    hash: string;
}
export interface ConsensusResult {
    submissions: Submission[];
    votes: Vote[];
    consensusSubmission: Submission | null;
}
export declare const SubmissionSchema: z.ZodObject<{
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
    submitterId: z.ZodString;
}, z.core.$strip>;
export declare const VoteSchema: z.ZodObject<{
    submissionId: z.ZodString;
    voterId: z.ZodString;
    value: z.ZodUnion<readonly [z.ZodLiteral<1>, z.ZodLiteral<-1>]>;
}, z.core.$strip>;
export declare const PollingUnitIdSchema: z.ZodString;
//# sourceMappingURL=index.d.ts.map