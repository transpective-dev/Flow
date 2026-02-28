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

    // Counts generic nesting depth DOWNWARD through typeParameters chain
    // Wrapper<Box<Envelope<'a'>>> → 3
    const countGenericDepth = (n: any): number => {
        if (!n.typeParameters?.params?.length) return 0;
        let maxDepth = 0;
        for (const param of n.typeParameters.params) {
            if (param.type === 'TSTypeReference' && param.typeParameters) {
                maxDepth = Math.max(maxDepth, 1 + countGenericDepth(param));
            }
        }
        return maxDepth > 0 ? maxDepth : 1; // has typeParameters → at least depth 1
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

        // For TSTypeReference: compute GTD downward and inject into breakdown
        if (node.type === 'TSTypeReference' && node.typeParameters) {
            const gtd = countGenericDepth(node);
            breakdown.push({ type: 'GenericTypeDepth', count: gtd });
        }

        return {
            id: node.id?.name || 'anonymous',
            type,
            line: node.loc?.start.line || 0,
            begin: node.loc?.start.line || 0,
            end: node.loc?.end.line || 0,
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

                console.log('here is path', path);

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
                // ✅ 核心过滤：没有 typeParameters 的直接跳过（非泛型）
                if (!path.node.typeParameters || !path.node.typeParameters.params?.length) {
                    return;
                }

                // ✅ 过滤嵌套泛型：只统计最外层
                // 例如：Array<Promise<User>> 只统计 Array，不统计 Promise
                const isNestedGeneric = path.findParent((p: any) =>
                    p.isTSTypeParameterInstantiation() || p.isTSTypeReference()
                );
                if (isNestedGeneric) return;

                // ✅ 记录泛型实例化
                const record = createScopeRecord(path, 'TSTypeReference');
                record.conditions = analyzeNodeConditions(path.node);

                instantiations.push(record);
                scopeManager.push(record);
            },
            exit(path: any) {
                // ✅ 同样过滤，保持 enter/exit 对称
                if (!path.node.typeParameters || !path.node.typeParameters.params?.length) {
                    return;
                }

                const isNestedGeneric = path.findParent((p: any) =>
                    p.isTSTypeParameterInstantiation() || p.isTSTypeReference()
                );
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