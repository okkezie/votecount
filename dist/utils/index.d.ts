import { Block } from '../types';
export declare function calculateHash(block: Omit<Block, 'hash'>): string;
export declare function generateId(): string;
export declare function getTimestamp(): string;
export declare function mineBlock(block: Omit<Block, 'hash'>): Block;
export declare function loadChain(): Block[];
export declare function saveChain(chain: Block[]): void;
export declare function isChainValid(chain: Block[]): boolean;
//# sourceMappingURL=index.d.ts.map