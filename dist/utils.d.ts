import type { Block, ChainData } from './types';
export declare const calculateHash: (block: Block | Omit<Block, "hash">) => string;
export declare const isValidHash: (hash: string) => boolean;
export declare const isValidBlock: (block: Block, previousBlock: Block) => boolean;
export declare const isValidChain: (chain: Block[]) => boolean;
export declare const loadChainData: () => ChainData;
export declare const saveChainData: (data: ChainData) => void;
export declare const loadQueues: () => {
    submissions: any[];
    votes: any[];
};
export declare const generateId: () => string;
export declare class SimpleEventEmitter {
    private listeners;
    on(event: string, listener: (...args: any[]) => void): void;
    emit(event: string, ...args: any[]): void;
}
//# sourceMappingURL=utils.d.ts.map