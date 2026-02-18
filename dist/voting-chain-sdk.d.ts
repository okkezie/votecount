import type { ResultSummary, VotingEvent, VotingChainEvents } from './types';
export declare class VotingChainSDK implements VotingChainEvents {
    private chain;
    private p2p;
    private eventEmitter;
    constructor();
    init(): Promise<void>;
    submitResult(data: any, unitId?: string, deviceKey?: string, nonce?: number): Promise<void>;
    voteOnSubmission(submissionId: string, value: number, deviceKey?: string, nonce?: number): Promise<void>;
    getResults(unitId: string): ResultSummary;
    syncWithPeers(peerMultiaddrs?: string[]): Promise<void>;
    setOnline(online: boolean): void;
    on(event: VotingEvent, listener: (...args: any[]) => void): void;
    emit(event: VotingEvent, ...args: any[]): void;
    getP2PMultiaddr(): string | undefined;
    getDevicePublicKey(): string;
    getNormalizedDeviceKey(): string;
    shutdown(): Promise<void>;
}
export default VotingChainSDK;
//# sourceMappingURL=voting-chain-sdk.d.ts.map