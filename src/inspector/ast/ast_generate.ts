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
                console.log('lines: ', lines);
                const objects: any[] = [];
                const instantiations: any[] = [];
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
                    diagnos: { inst: [], obj: [] }
                };

                // Merge all visitors into single traverse config
                const visitors = {
                    ...createScopeVisitor(scopeManager, lines, objects, instantiations),
                    ...createTypesVisitor(scopeManager, typeRecorder),
                    ...createConditionsVisitor(scopeManager),
                    ...createImportsVisitor(imports, lines)
                };

                // Execute traversal
                traverse(ast, visitors);

                // Finalize results
                data.imports = imports;
                data.diagnos.inst = instantiations;
                data.diagnos.obj = objects;

                console.log('✅ Analysis complete:', {
                    objects: objects.length,
                    instantiations: instantiations.length,
                    imports: imports.length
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