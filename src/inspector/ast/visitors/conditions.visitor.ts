/**
 * Condition Visitor - Tracks control flow statements
 * Attributes conditions to current scope
 */

import { ScopeManager } from '../utils/scope-manager.ts';

export function createConditionsVisitor(
    scopeManager: ScopeManager
): Record<string, any> {
    
    const recordCondition = (name: string): void => {
        const scope = scopeManager.getSafeCurrent();
        scope.conditions[name] = (scope.conditions[name] || 0) + 1;
    };

    return {
        // Conditional statements
        IfStatement() { recordCondition('if'); },
        SwitchStatement() { recordCondition('switch'); },
        ConditionalExpression() { recordCondition('ternary'); },
        
        // Logical operators
        LogicalExpression() { recordCondition('logical'); },
        
        // Loops
        ForStatement() { recordCondition('loop'); },
        WhileStatement() { recordCondition('loop'); },
        DoWhileStatement() { recordCondition('loop'); },
        ForInStatement() { recordCondition('loop'); },
        ForOfStatement() { recordCondition('loop'); },
        
        // Method calls
        MemberExpression() { recordCondition('method'); },

        // just method
        CallExpression() { recordCondition('methodChain'); },
        MethodDefinition() { recordCondition('methodChain'); }
    };
}