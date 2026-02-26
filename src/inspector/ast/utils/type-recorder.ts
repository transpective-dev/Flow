/**
 * Type Recorder - Records type usage with context and severity
 */

import { ScopeManager } from './scope-manager.ts';
import { getTypeContext, calculateTypeSeverity } from './helper.ts';

export class TypeRecorder {
    constructor(private scopeManager: ScopeManager) {}

    /**
     * Record a type occurrence with full context
     */
    record(typeName: string, path: any): void {
        const scope = this.scopeManager.getSafeCurrent();
        const line = path.node.loc?.start.line || 0;
        const context = getTypeContext(path);
        const severity = calculateTypeSeverity(typeName, context);

        // Update summary counts
        scope.types.summary[typeName] = (scope.types.summary[typeName] || 0) + 1;

        // Add detailed record
        console.log('here is record')
        scope.types.details.push({
            kind: typeName,
            context,
            line,
            severity,
            name: typeName
        });
    }

    /**
     * Record a type reference (e.g., Dict<T>, Map<K,V>)
     */
    recordReference(path: any): void {
        const scope = this.scopeManager.getSafeCurrent();
        const typeName = path.node.typeName?.name || 'unknown';
        
        if (!scope.types.summary.references) {
            scope.types.summary.references = 0;
        }
        scope.types.summary.references += 1;

        scope.types.details.push({
            kind: 'reference',
            context: 'type_reference',
            line: path.node.loc?.start.line || 0,
            severity: 'info',
            name: typeName
        });
    }
}