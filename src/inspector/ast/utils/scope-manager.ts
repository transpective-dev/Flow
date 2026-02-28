/**
 * Scope Manager - Tracks nested AST scopes
 * Ensures every node has a parent scope for attribution
 */

export interface ScopeRecord {
    id: string;
    type: string;
    line: number;
    begin: number;
    end: number;
    head: string;
    conditions: Record<string, number>;
    types: {
        count: number;
        details: Array<{
            kind: string;
            line: number[];
            count: number;
            details: Array<{
                ctx: string;
                count: number;
            }>;
        }>;
    };
    estFields?: number;
    depth?: {
        depth: number;
        breakdown: Array<{ type: string; count: number }>;
    };
    entropyLevel?: number;
}

export class ScopeManager {
    private stack: ScopeRecord[] = [];
    private globalScope: ScopeRecord;

    constructor() {
        this.globalScope = this.createGlobalScope();
    }

    private createGlobalScope(): ScopeRecord {
        return {
            id: 'global',
            type: 'Program',
            line: 0,
            begin: 0,
            end: 0,
            head: 'Program',
            conditions: {},
            types: { count: 0, details: [] },
            depth: { depth: 0, breakdown: [] },
            estFields: 0,
            entropyLevel: 0
        };
    }

    /**
     * Push a new scope onto the stack
     */
    push(scope: ScopeRecord): void {
        this.stack.push(scope);
    }

    /**
     * Pop the current scope from the stack
     */
    pop(): void {
        this.stack.pop();
    }

    /**
     * Get the current active scope
     */
    getCurrent(): ScopeRecord | null {
        return this.stack.length > 0 ? this.stack[this.stack.length - 1] : null;
    }

    /**
     * Get current scope or fallback to global
     */
    getSafeCurrent(): ScopeRecord {
        return this.getCurrent() || this.globalScope;
    }

    /**
     * Reset manager for new file analysis
     */
    reset(): void {
        this.stack = [];
        this.globalScope = this.createGlobalScope();
    }

    /**
     * Get global scope (for unattributed nodes)
     */
    getGlobalScope(): ScopeRecord {
        return this.globalScope;
    }

    /**
     * Get all scopes for final output
     */
    getAllScopes(): ScopeRecord[] {
        return [...this.stack, this.globalScope];
    }
}