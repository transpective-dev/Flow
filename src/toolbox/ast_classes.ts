export interface TypeDetail {
    kind: string;
    context: string;
    line: number;
    severity: string;
    codeSnippet: string;
}

export interface ScopeRecord {
    id: string;
    type: string;
    line: number;
    conditions: Record<string, number>;
    types: {
        summary: Record<string, number>;
        details: TypeDetail[];
    };
    head: string;
}

export class ScopeManager {
    private stack: ScopeRecord[] = [];

    push(scope: ScopeRecord) {
        this.stack.push(scope);
    }

    pop() {
        this.stack.pop();
    }

    getCurrent(): ScopeRecord | null {
        return this.stack.length > 0 ? this.stack[this.stack.length - 1] : null;
    }

    // Ensure every node has a scope (fallback to Global)
    getSafeCurrent(): ScopeRecord {
        return this.getCurrent() || this.globalScope;
    }

    private globalScope: ScopeRecord = {
        id: 'global',
        type: 'Program',
        line: 0,
        conditions: {},
        types: { summary: {}, details: [] },
        head: 'global execution context'
    };

    reset() {
        this.stack = [];
        this.globalScope.conditions = {};
        this.globalScope.types = { summary: {}, details: [] };
    }

    getGlobalScope(): ScopeRecord {
        return this.globalScope;
    }
}

export class TypeRecorder {
    constructor(private scopeManager: ScopeManager) { }

    record(typeName: string, path: any, context: string, linesNoSpace: string[]) {
        const scope = this.scopeManager.getSafeCurrent();
        const line = path.node.loc?.start.line || 0;
        const severity = this.calculateSeverity(typeName, context);

        // Update Summary
        scope.types.summary[typeName] = (scope.types.summary[typeName] || 0) + 1;

        // Extract a simple code snippet around the line where it was found
        const codeSnippet = line > 0 && linesNoSpace.length >= line
            ? linesNoSpace[line - 1].substring(0, 80) // limit to 80 chars
            : "unknown source";

        // Update Details
        scope.types.details.push({
            kind: typeName,
            context,
            line,
            severity,
            codeSnippet
        });
    }

    private calculateSeverity(typeName: string, context: string): 'high' | 'medium' | 'low' | 'info' {
        if (typeName === 'any' || typeName === 'unknown') {
            if (context === 'assertion') return 'high';
            if (context === 'annotation') return 'medium';
            if (context === 'generic_param') return 'medium';
            if (context === 'array_element') return 'medium';
            return 'low';
        }
        return 'info';
    }
}

export class ConditionRecorder {
    constructor(private scopeManager: ScopeManager) { }

    record(conditionName: string) {
        const scope = this.scopeManager.getSafeCurrent();
        scope.conditions[conditionName] = (scope.conditions[conditionName] || 0) + 1;
    }
}
