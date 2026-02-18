import type { Block, ChainData, Submission, Vote } from '../types';
export declare const calculateHash: (block: Block | Omit<Block, "hash"> | any) => string;
export declare const isValidHash: (hash: string) => boolean;
export declare const isValidBlock: (block: Block, previousBlock: Block) => boolean;
export declare const isValidChain: (chain: Block[]) => boolean;
export declare function isChainValid(chain: Block[]): boolean;
export declare const loadChainData: () => ChainData;
export declare const saveChainData: (data: ChainData) => void;
export declare function loadChain(): Block[];
export declare function saveChain(chain: Block[]): void;
export declare function generateId(): string;
export declare function getTimestamp(): string;
export declare function mineBlock(block: Omit<Block, 'hash'>): Block;
export declare class SimpleEventEmitter {
    private listeners;
    on(event: string, listener: (...args: any[]) => void): void;
    emit(event: string, ...args: any[]): void;
}
export declare const loadQueues: () => {
    submissions: Submission[];
    votes: Vote[];
};
//# sourceMappingURL=index.d.ts.map