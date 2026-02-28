/**
 * Scope Visitor - Manages AST scope tracking
 * Handles Program, Functions, Classes, Objects
 */

import { ScopeManager, ScopeRecord } from '../utils/scope-manager.ts';
import { getLineContent, shouldTrackNode, analyzeNodeConditions } from '../utils/helper.ts';

export function createScopeVisitor(
    scopeManager: ScopeManager,
    lines: string[],
    objects: any[],
    instantiations: any[]
): Record<string, any> {

    // Structural node types that count as a real depth layer
    const STRUCTURAL_NODES = new Set([
        'FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression',
        'ClassDeclaration', 'ClassExpression',
        'ObjectExpression',
        'TSInterfaceDeclaration', 'TSTypeAliasDeclaration', 'TSTypeLiteral',
        'TSTypeReference', 'TSTypeParameterInstantiation', 'TSIntersectionType', 'TSUnionType',
        'NewExpression', 'CallExpression'
    ]);

    // Recursively count all fields/members at every nesting level
    const countFieldsRecursive = (n: any): number => {
        const members =
            n.properties ||       // ObjectExpression
            n.body?.body ||       // Class / TSInterface
            n.members ||          // TSTypeLiteral
            [];
        let total = members.length;
        for (const m of members) {
            const val = m.value || m.typeAnnotation?.typeAnnotation || m.initializer;
            if (val && (
                val.type === 'ObjectExpression' ||
                val.type === 'TSTypeLiteral'
            )) {
                total += countFieldsRecursive(val);
            }
        }
        return total;
    };

    // Returns the maximum nesting depth inside this node (looking downward, not ancestors)
    const maxInternalDepth = (n: any): number => {
        const members =
            n.properties ||
            n.body?.body ||
            n.members ||
            [];
        let max = 0;
        for (const m of members) {
            const val = m.value || m.typeAnnotation?.typeAnnotation || m.initializer;
            if (val && (
                val.type === 'ObjectExpression' ||
                val.type === 'TSTypeLiteral'
            )) {
                max = Math.max(max, 1 + maxInternalDepth(val));
            }
        }
        return max;
    };

    const createScopeRecord = (path: any, type: string): ScopeRecord => {
        const node = path.node;

        // Recursive estFields — total field count including nested objects
        const estFields = countFieldsRecursive(node);

        // Internal depth — how deep the structure goes downward
        const internalDepth = maxInternalDepth(node);

        // Ancestor breakdown — needed for GTD (Generic Type Depth) entropy scoring
        const breakdownMap: Record<string, number> = {};
        let p = path;
        while (p.parentPath) {
            p = p.parentPath;
            const t = p.node.type;
            if (STRUCTURAL_NODES.has(t)) {
                breakdownMap[t] = (breakdownMap[t] || 0) + 1;
            }
        }
        const breakdown = Object.entries(breakdownMap).map(([type, count]) => ({ type, count }));

        return {
            id: node.id?.name || 'anonymous',
            type,
            line: node.loc?.start.line || 0,
            head: getLineContent(lines, node.loc?.start.line || 0),
            conditions: {},
            types: { count: 0, details: [] },
            estFields,
            depth: { depth: internalDepth, breakdown },
            entropyLevel: 0
        };
    };

    return {
        // Program scope - root of all scopes
        Program: {
            enter() { scopeManager.reset(); },
            exit() {
                const global = scopeManager.getGlobalScope();
                objects.push({ ...global, id: 'global', type: 'Program' });
            }
        },

        // Function and Class scopes
        "FunctionDeclaration|FunctionExpression|ArrowFunctionExpression|ClassDeclaration|ClassExpression": {
            enter(path: any) {
                console.log('!nodes: ', path.node.type);
                const record = createScopeRecord(path, path.node.type);
                objects.push(record);
                scopeManager.push(record);
            },
            exit() { scopeManager.pop(); }
        },

        // Object and Type definition scopes
        "ObjectExpression|TSInterfaceDeclaration|TSTypeAliasDeclaration": {
            enter(path: any) {
                if (!shouldTrackNode(path.node)) return;

                const record = createScopeRecord(path, path.node.type);
                record.conditions = analyzeNodeConditions(path.node);

                const category = path.node.type === 'ObjectExpression' ? 'obj' : 'type';
                objects.push({ ...record, category });
                scopeManager.push(record);
            },
            exit(path: any) {
                if (!shouldTrackNode(path.node)) return;
                scopeManager.pop();
            }
        },

        TSTypeReference: {
            enter(path: any) {
                if (!path.node.typeParameters) return;

                // Stop double-counting nested generics
                // If this Wrapper<Box<Envelope>> is already inside another generic argument list (TSTypeParameterInstantiation),
                // we skip it, so only the OUTERMOST `Wrapper` creates the tracking scope.
                const isNestedGeneric = path.findParent((p: any) => p.isTSTypeParameterInstantiation());
                if (isNestedGeneric) return;

                const record = createScopeRecord(path, 'TSTypeReference');
                record.conditions = analyzeNodeConditions(path.node);
                instantiations.push(record);
                scopeManager.push(record);
            },
            exit(path: any) {
                if (!path.node.typeParameters) return;

                const isNestedGeneric = path.findParent((p: any) => p.isTSTypeParameterInstantiation());
                if (isNestedGeneric) return;

                scopeManager.pop();
            }
        },

        // New expression (instantiation)
        NewExpression: {
            enter(path: any) {
                if (!shouldTrackNode(path.node)) return;

                const record = createScopeRecord(path, 'NewExpression');
                record.conditions = analyzeNodeConditions(path.node);
                instantiations.push(record);
            }
        },

        // Call expression with generics
        CallExpression: {
            enter(path: any) {
                if (!path.node.typeParameters) return;

                const record = createScopeRecord(path, 'CallExpression');
                record.conditions = analyzeNodeConditions(path.node);
                instantiations.push(record);
                scopeManager.push(record);
            },
            exit(path: any) {
                if (!path.node.typeParameters) return;
                scopeManager.pop();
            }
        }
    };
}