/**
 * Type Recorder - Records type usage with context and severity
 */

import { ScopeManager } from './scope-manager.ts';
import { getTypeContext } from './helper.ts';

export class TypeRecorder {
    constructor(private scopeManager: ScopeManager) { }

    /**
     * Record a type occurrence with full context
     */
    record(typeName: string, path: any): void {
        const scope = this.scopeManager.getSafeCurrent();
        const line = path.node.loc?.start.line || 0;
        const context = getTypeContext(path);

        scope.types.count += 1;

        let kindEntry = scope.types.details.find(d => d.kind === typeName);
        if (!kindEntry) {
            kindEntry = { kind: typeName, line: [], count: 0, details: [] };
            scope.types.details.push(kindEntry);
        }

        kindEntry.count += 1;
        if (!kindEntry.line.includes(line)) {
            kindEntry.line.push(line);
        }

        let ctxEntry = kindEntry.details.find(d => d.ctx === context);
        if (!ctxEntry) {
            ctxEntry = { ctx: context, count: 0 };
            kindEntry.details.push(ctxEntry);
        }
        ctxEntry.count += 1;
    }

    /**
     * Record a type reference (e.g., Dict<T>, Map<K,V>)
     */
    recordReference(path: any): void {
        const scope = this.scopeManager.getSafeCurrent();
        const typeName = path.node.typeName?.name || 'unknown';
        const line = path.node.loc?.start.line || 0;
        const context = getTypeContext(path);

        scope.types.count += 1;

        let kindEntry = scope.types.details.find(d => d.kind === typeName);
        if (!kindEntry) {
            kindEntry = { kind: typeName, line: [], count: 0, details: [] };
            scope.types.details.push(kindEntry);
        }

        kindEntry.count += 1;
        if (!kindEntry.line.includes(line)) {
            kindEntry.line.push(line);
        }

        let ctxEntry = kindEntry.details.find(d => d.ctx === context);
        if (!ctxEntry) {
            ctxEntry = { ctx: context, count: 0 };
            kindEntry.details.push(ctxEntry);
        }
        ctxEntry.count += 1;
    }
}