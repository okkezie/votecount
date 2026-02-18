import { Block, Transaction, Submission, Vote } from '../types';
export declare class Blockchain {
    private chain;
    constructor();
    private createGenesisBlock;
    getLatestBlock(): Block;
    addTransaction(transaction: Transaction): Block;
    createSubmission(submissionData: Omit<Submission, 'id' | 'submittedAt'>): Block;
    createVote(voteData: Omit<Vote, 'id' | 'votedAt'>): Block;
    getChain(): Block[];
    hasSubmission(submissionId: string): boolean;
    hasVoteFromVoter(voterId: string, submissionId: string): boolean;
    findMatchingSubmission(submissionData: Omit<Submission, 'id' | 'submittedAt' | 'submitterId'>): Submission | null;
    getResultsForUnit(pollingUnitId: string): {
        submissions: Submission[];
        votes: Vote[];
        consensusSubmission: Submission | null;
    };
    validateChain(): boolean;
    reset(): void;
}
//# sourceMappingURL=Blockchain.d.ts.map