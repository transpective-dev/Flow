/**
 * Type Visitor - Detects and records all type usages
 * Handles keywords, arrays, assertions, and references
 */

import { ScopeManager } from '../utils/scope-manager.ts';
import { TypeRecorder } from '../utils/type-recorder.ts';

export function createTypesVisitor(
    scopeManager: ScopeManager,
    typeRecorder: TypeRecorder
): Record<string, any> {

    console.log('now in types');
    
    return {
        // Primitive type keywords
        "TSAnyKeyword|TSUnknownKeyword|TSVoidKeyword|TSNeverKeyword": {
            enter(path: any) {
                console.log('nodes: ', path.node.type)
                const typeName = path.node.type
                .replace('TS', '')
                .replace('Keyword', '')
                .toLowerCase();
                typeRecorder.record(typeName, path);
            }
        },
        
        // Common type keywords
        "TSStringKeyword|TSNumberKeyword|TSBooleanKeyword|TSObjectKeyword": {
            enter(path: any) {
                console.log('nodes: ', path.node.type)
                const typeName = path.node.type
                .replace('TS', '')
                .replace('Keyword', '')
                .toLowerCase();
                typeRecorder.record(typeName, path);
            }
        },
        
        // Complex type structures (wrappers)
        "TSArrayType|TSFunctionType|TSTupleType": {
            enter(path: any) {
                console.log('nodes: ', path.node.type)
                const typeName = path.node.type.replace('TS', '').toLowerCase();
                typeRecorder.record(typeName, path);
            }
        },
        
        // Type intersections and unions
        "TSIntersectionType|TSUnionType": {
            enter(path: any) {
                console.log('nodes: ', path.node.type)
                console.log('nodes: ', path.node.type)
                const typeName = path.node.type.replace('TS', '').toLowerCase();
                typeRecorder.record(typeName, path);
            }
        },
        
        // Type assertions (as any, <any>, value!)
        "TSAsExpression|TSTypeAssertion|TSNonNullExpression": {
            enter(path: any) {
                console.log('nodes: ', path.node.type)
                const scope = scopeManager.getSafeCurrent();
                scope.conditions.typeAssertion = (scope.conditions.typeAssertion || 0) + 1;
            }
        },
        
        // Generic parameters
        "TSTypeParameter|TSTypeParameterDeclaration|TSTypeParameterInstantiation": {
            enter(path: any) {
                console.log('nodes: ', path.node.type)
                const scope = scopeManager.getSafeCurrent();
                scope.conditions.genericParams = (scope.conditions.genericParams || 0) + 1;
            }
        },
        
        // Type references (Dict<T>, Map<K,V>)
        TSTypeReference: {
            enter(path: any) {
                console.log('nodes: ', path.node.type)
                typeRecorder.recordReference(path);
            }
        }
    };
}