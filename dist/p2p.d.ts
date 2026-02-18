import { VotingChain } from './blockchain';
export declare class P2PSync {
    private node?;
    private chain;
    private protocol;
    constructor(chain: VotingChain);
    start(): Promise<void>;
    syncWithPeers(peerMultiaddrs?: string[]): Promise<void>;
    private mergeChains;
    private isValidChain;
    private mergeTransactionsConservatively;
    private hasTransaction;
    stop(): Promise<void>;
    getMultiaddr(): string | undefined;
}
//# sourceMappingURL=p2p.d.ts.map