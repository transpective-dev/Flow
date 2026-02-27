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

    const createScopeRecord = (path: any, type: string): ScopeRecord => {
        const node = path.node;

        // Direct member count only (no recursive traverse — avoids sub-object inflation)
        let estFields = 0;
        if (node.type === 'ObjectExpression') estFields = node.properties?.length || 0;
        else if (node.type === 'ClassDeclaration' || node.type === 'ClassExpression') estFields = node.body?.body?.length || 0;
        else if (node.type === 'TSInterfaceDeclaration') estFields = node.body?.body?.length || 0;
        else if (node.type === 'TSTypeLiteral') estFields = node.members?.length || 0;
        else if (node.type === 'TSTypeAliasDeclaration' && node.typeAnnotation?.members) estFields = node.typeAnnotation.members.length;

        // Depth: only count structurally meaningful ancestor nodes
        let depth = 0;
        let p = path;
        const breakdownMap: Record<string, number> = {};
        while (p.parentPath) {
            p = p.parentPath;
            const t = p.node.type;
            if (STRUCTURAL_NODES.has(t)) {
                depth++;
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
            depth: { depth, breakdown },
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

        // Type reference with generics
        TSTypeReference: {
            enter(path: any) {
                if (!path.node.typeParameters) return;

                const record = createScopeRecord(path, 'TSTypeReference');
                record.conditions = analyzeNodeConditions(path.node);
                instantiations.push(record);
                scopeManager.push(record);
            },
            exit(path: any) {
                if (!path.node.typeParameters) return;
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