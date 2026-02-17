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
    getResultsForUnit(pollingUnitId: string): {
        submissions: Submission[];
        votes: Vote[];
        consensusSubmission: Submission | null;
    };
    validateChain(): boolean;
}
//# sourceMappingURL=Blockchain.d.ts.map