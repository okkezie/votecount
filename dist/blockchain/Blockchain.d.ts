import { Block, Submission, Vote, ConsensusResult } from '../types';
import { DeviceKeyManager } from '../security';
export declare class Blockchain {
    private chainData;
    private events;
    private online;
    private miningQueue;
    private keyManager;
    constructor();
    getKeyManager(): DeviceKeyManager;
    private mineBlock;
    private getLatestBlock;
    private addBlock;
    addSubmission(submission: Submission): Promise<void>;
    addVote(vote: Vote): Promise<void>;
    private processQueues;
    getChain(): Block[];
    replaceChain(newChain: Block[]): boolean;
    setOnline(online: boolean): void;
    on(event: string, listener: (...args: any[]) => void): void;
    emit(event: string, ...args: any[]): void;
    private isDuplicateNonce;
    hasSubmission(submissionId: string): boolean;
    hasVoteFromPublicKey(publicKey: string, submissionId: string): boolean;
    findMatchingSubmission(submission: Submission): Submission | null;
    private getAllDataForUnit;
    getResults(pollingUnitId: string): ConsensusResult;
    validateChain(): boolean;
    createSubmission(submissionData: any): Promise<Block>;
    createVote(voteData: any): Promise<Block>;
    reset(): void;
}
//# sourceMappingURL=Blockchain.d.ts.map