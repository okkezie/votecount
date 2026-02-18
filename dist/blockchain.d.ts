import type { Block, Submission, Vote } from './types';
import { DeviceKeyManager } from './security';
export declare class VotingChain {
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
    getAllDataForUnit(unitId: string): {
        submissions: Submission[];
        votes: Vote[];
    };
    getResults(unitId: string): import('./types').ResultSummary;
}
//# sourceMappingURL=blockchain.d.ts.map