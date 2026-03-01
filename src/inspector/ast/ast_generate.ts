/**
 * Worker Entry Point - AST Analysis
 * Clean and minimal - delegates to visitor modules
 */

import { parentPort } from "worker_threads";
import { parse } from '@babel/parser';
import babelTraverse from '@babel/traverse';

const traverse = (babelTraverse as any).default || babelTraverse;

import type { AST } from "../interface.ts";
import toolbox from "../../toolbox/converter.ts";

// Import utilities
import { getSafeLines, debugLineDiscrepancy } from './utils/helper.ts';
import { ScopeManager } from './utils/scope-manager.ts';
import { TypeRecorder } from './utils/type-recorder.ts';

// Import visitors
import { createScopeVisitor } from './visitors/scope.visitor.ts';
import { createTypesVisitor } from './visitors/types.visitor.ts';
import { createConditionsVisitor } from './visitors/conditions.visitor.ts';
import { createImportsVisitor } from './visitors/imports.visitor.ts';

// ============================================================================
// WORKER MESSAGE HANDLER
// ============================================================================

if (parentPort) {
    parentPort.on('message', async (task: { code: string, payloads: any }) => {
        await new Promise((resolve, reject) => {
            console.log('🔧 Starting AST analysis...');

            try {
                // Parse AST
                const ast = parse(task.code, {
                    sourceType: 'module',
                    plugins: ['jsx', 'typescript']
                });

                // Debug line discrepancy
                debugLineDiscrepancy(task.code, ast);

                // Prepare data structures
                const lines = getSafeLines(task.code);
                const objects: any[] = [];
                const instantiations: any[] = [];
                const others: any[] = [];
                const imports: any[] = [];

                // Initialize managers
                const scopeManager = new ScopeManager();
                const typeRecorder = new TypeRecorder(scopeManager);

                // Build AST result
                const data: AST = {
                    fileName: task.payloads.file.name || "Unknown",
                    filePath: task.payloads.file.path?.replace(/\\/g, '/') || "Unknown",
                    kind: toolbox.fileKindDetector(
                        task.payloads.file.path?.replace(/\\/g, '/') || "Unknown"
                    ),
                    lines: lines.length,
                    fileSize: toolbox.sizeConverter(Buffer.byteLength(task.code)),
                    imports: [],
                    diagnos: { inst: [], obj: [], other: [] }
                };

                // Helper to safely merge Babel visitors without clobbering identical keys
                const mergeVisitors = (visitorsArray: any[]) => {
                    const merged: Record<string, any> = {};
                    for (const v of visitorsArray) {
                        for (const [key, val] of Object.entries(v)) {
                            const value = val as any;
                            if (!merged[key]) merged[key] = { enter: [], exit: [] };
                            if (value.enter) merged[key].enter.push(value.enter);
                            if (value.exit) merged[key].exit.push(value.exit);
                            if (typeof value === 'function') merged[key].enter.push(value);
                        }
                    }
                    const result: Record<string, any> = {};
                    for (const [key, handlers] of Object.entries(merged)) {
                        result[key] = {};
                        if (handlers.enter && handlers.enter.length > 0) {
                            result[key].enter = function (path: any, state: any) {
                                for (const fn of handlers.enter) fn(path, state);
                            };
                        }
                        if (handlers.exit && handlers.exit.length > 0) {
                            result[key].exit = function (path: any, state: any) {
                                for (const fn of handlers.exit) fn(path, state);
                            };
                        }
                    }
                    return result;
                };

                // Merge all visitors safely
                const visitors = mergeVisitors([
                    createScopeVisitor(scopeManager, lines, objects, instantiations, others),
                    createTypesVisitor(scopeManager, typeRecorder),
                    createConditionsVisitor(scopeManager),
                    createImportsVisitor(imports, lines)
                ]);

                // Execute traversal
                const act_start = performance.now();
                traverse(ast, visitors);
                const act_end = performance.now();

                // Finalize results
                data.imports = imports;
                data.diagnos.inst = instantiations;
                data.diagnos.obj = objects;
                data.diagnos.other = others;
                data._actMs = act_end - act_start; // pure CPU parse time, used by main thread

                console.log('✅ Analysis complete:', {
                    objects: objects.length,
                    instantiations: instantiations.length,
                    others: others.length,
                    imports: imports.length,
                    actMs: data._actMs.toFixed(2)
                });

                // Send result
                resolve((() => {
                    parentPort!.postMessage({ success: true, data });
                })());

            } catch (error) {
                console.error('❌ Analysis failed:', error);
                reject((() => {
                    parentPort!.postMessage({
                        success: false,
                        error: (error as Error).message
                    });
                })());
            }
        });
    });
}