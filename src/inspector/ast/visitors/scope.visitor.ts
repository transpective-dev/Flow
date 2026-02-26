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
    
    const createScopeRecord = (node: any, type: string): ScopeRecord => ({
        id: node.id?.name || 'anonymous',
        type,
        line: node.loc?.start.line || 0,
        head: getLineContent(lines, node.loc?.start.line || 0),
        conditions: {},
        types: { summary: {}, details: [] }
    });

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
                console.log('!nodes: ', path.node.type)
                const record = createScopeRecord(path.node, path.node.type);
                objects.push(record);
                scopeManager.push(record);
            },
            exit() { scopeManager.pop(); }
        },

        // Object and Type definition scopes
        "ObjectExpression|TSInterfaceDeclaration|TSTypeAliasDeclaration": {
            enter(path: any) {
                if (!shouldTrackNode(path.node)) return;
                
                const record = createScopeRecord(path.node, path.node.type);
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
                
                const record = createScopeRecord(path.node, 'TSTypeReference');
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
                
                const record = createScopeRecord(path.node, 'NewExpression');
                record.conditions = analyzeNodeConditions(path.node);
                instantiations.push(record);
            }
        },

        // Call expression with generics
        CallExpression: {
            enter(path: any) {
                if (!path.node.typeParameters) return;
                
                const record = createScopeRecord(path.node, 'CallExpression');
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