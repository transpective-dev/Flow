// @ts-ignore - Vite types used for plugin interface
import type { Plugin } from "vite";
import { writeFile } from "node:fs";
import { resolve } from "node:path";
import { formAssign } from "./assign.ts";

export const assign = new formAssign;

import { analyzeCode } from "./analyzer.ts";
import { ast_paylaods, bundlePkg } from "./interface.ts";
import toolbox from "../toolbox/converter.ts";
import { isBackendBuild, isRendererBuild } from "../toolbox/backgroundChecker.ts";

const name = "flow-inspector";

const frontendPlugin = (): Plugin => {

    let getContent: {
        [id: string]: string
    } = {};

    let start: number;
    let moduleCount: number = 0;
    let config: any = null;
    let isActive: boolean = false;

    return {
        name: name,

        configResolved(resolvedConfig) {
            config = resolvedConfig;
            isActive = isRendererBuild(config);
            if (isActive) {
                console.log('[Flow] ✅ Frontend Plugin Activated');
            } else {
                console.log('[Flow] ⏭️ Frontend Plugin Skipped (Backend Build Detected)');
            }
        },

        buildStart() {
            if (!isActive) return;
            console.log("[Frontend Inspection]: Start");
            start = performance.now();
        },

        async transform(code, id) {
            if (!isActive) return null;
            if (!id.includes('node_modules')) {
                moduleCount++;
                getContent[id] = code;
            }
            return null;
        },

        closeBundle() {
            if (!isActive) return;
            const end = performance.now();
            console.log(`[Frontend Report]: End in ${end - start}ms`);
            console.log(`[Frontend Report]: module count in ${moduleCount}`);

            const resolvedPath = resolve('dist', 'data.json');

            writeFile(resolvedPath, JSON.stringify(getContent), (err) => {
                if (err) {
                    console.error('[Frontend Error]: failed to write data.json', err);
                } else {
                    console.log('[Frontend Error]: data.json written successfully');
                }
            });
        },
    };
};

export let registerEntry = new Set<string>();
let successList: { [key: string]: any[] } = {};
let moduleCount: number = 0;
let failedList: string[] = [];
let collectedPromises: Promise<any>[] = [];

export const reseter = () => {
    registerEntry.clear();
    successList = {};
    failedList = [];
    collectedPromises = [];
    moduleCount = 0;
    assign.reset();
};

// ── Entry Owner Resolution (BFS via Rollup Module Graph) ──
// Traces a module's importer chain backwards to find which registered entry owns it.
// Uses BFS to handle deep dependency chains and circular imports safely.
function resolveEntryOwner(ctx: any, id: string): string | null {
    const visited = new Set<string>();
    const queue = [id];

    while (queue.length > 0) {
        const current = queue.shift()!;
        if (visited.has(current)) continue;
        visited.add(current);

        // Check both original and normalized forms against registerEntry
        const normalized = current.replace(/\\/g, '/');
        if (registerEntry.has(normalized)) return normalized;
        if (registerEntry.has(current)) return current.replace(/\\/g, '/');

        try {
            const info = ctx.getModuleInfo(current);
            if (info?.importers) {
                for (const imp of info.importers) {
                    if (!visited.has(imp)) queue.push(imp);
                }
            }
        } catch {
            // getModuleInfo may not be available for all modules
        }
    }
    return null;
}

// ── Backend Plugin (Vite) ──
// Uses Vite's transform/buildStart/closeBundle hooks.
// No NODE_OPTIONS, no esbuild patching, no ESM loader needed.
const backendVitePlugin = (): Plugin => {

    let start: number;

    let entryPath: string = 'unknown';

    let config: any = null;
    let isActive: boolean = false;

    let bundleStart: number = 0;
    const chunkTracker = new Map<string, number>();

    return {
        name: `${name}-backend`,

        configResolved(resolvedConfig) {

            config = resolvedConfig;

            isActive = isBackendBuild(config);

            if (isActive) {
                console.log('[Flow] ✅ Backend Plugin Activated');
            } else {
                console.log('[Flow] ⏭️ Backend Plugin Skipped (Renderer Build Detected)');
            }

        },

        buildStart(options) {

            if (!isActive) return;

            console.log("[Backend Inspection]: Start (Vite)");

            start = performance.now();
            const inputs: string[] = [];

            if (typeof options.input === 'string') {
                inputs.push(options.input);
            } else if (Array.isArray(options.input)) {
                inputs.push(...options.input);
            } else if (typeof options.input === 'object' && options.input !== null) {
                inputs.push(...Object.values(options.input));
            }

            if (inputs.length > 0) {
                entryPath = inputs[0];
                inputs.forEach(input => registerEntry.add(input));
            }

            console.log('here is options: ', registerEntry);
        },

        // transform is called for every module — equivalent to esbuild's onLoad
        async transform(code, id) {

            try {

                if (!isActive) return null;

                // skip node_modules
                if (id.includes('node_modules')) return null;

                // only target source files
                if (!/\.(ts|js|tsx|jsx|vue)$/.test(id)) return null;

                const normalizedPath = id.replace(/\\/g, '/');

                const payloads: ast_paylaods = {
                    file: {
                        name: toolbox.trimFileName(normalizedPath),
                        path: normalizedPath,
                    }
                };

                console.log(payloads);

                moduleCount++;

                // Resolve entry owner NOW (synchronous) while Rollup plugin context is valid.
                // BFS traces importers chain back to the true entry via module graph.
                let ownerEntry: string;

                if (registerEntry.has(normalizedPath)) {
                    ownerEntry = normalizedPath;
                } else {
                    const resolved = resolveEntryOwner(this, id);
                    ownerEntry = resolved || entryPath;
                }

                const analyzeTask = analyzeCode(code, payloads).then((ast) => {
                    console.log('analysis finished');
                    assign.receiver('ast', ownerEntry, ast);
                    if (!successList[ownerEntry]) successList[ownerEntry] = [];
                    successList[ownerEntry].push(ast);
                    return ast;
                });

                collectedPromises.push(analyzeTask);

                console.log('myEntry: ', ownerEntry);
                // return null = transparent, don't modify source
                return null;

            } catch (error) {
                failedList.push(id);
                console.error(`[Backend Error]: Failed to analyze module ${id}`, error);
                return null;
            }
        },

        renderStart() {
            bundleStart = performance.now();
            chunkTracker.clear();
        },

        renderChunk(code, chunk) {
            chunkTracker.set(chunk.moduleIds[0], performance.now());
            console.log('chunk Tracker: ', chunk.moduleIds[0]);
            return null;
        },

        // get bundle info
        async generateBundle(options, bundle) {
            let totalSize = 0;

            let failed = 0;

            console.log('chunk tracking... ', chunkTracker);

            try {
                for (const [fileName, asset] of Object.entries(bundle)) {


                    if (asset.type === 'chunk') {
                        console.log('chunk Tracker 0: ', asset.moduleIds[0]);
                        const chunkStartTime = chunkTracker.get(asset.moduleIds[0]);
                        const sizeInKB = Buffer.byteLength(asset.code, 'utf8') / 1024;

                        totalSize += sizeInKB;

                        const chunkDuration = chunkStartTime! - bundleStart;

                        const content = {
                            name: fileName,
                            size: sizeInKB, // number
                            att: chunkDuration, // number
                            disposeSpeed: chunkDuration ? sizeInKB / (chunkDuration / 1000) : 0// number
                        };

                        assign.receiver('content', '', content);

                    }

                    if (asset.type === 'asset') {

                        let sizeInKB = 0;

                        if (typeof asset.source === 'string') {
                            sizeInKB = Buffer.byteLength(asset.source, 'utf8') / 1024;
                        } else {
                            sizeInKB = asset.source.byteLength / 1024;
                        }

                        const content = {
                            name: fileName,
                            size: sizeInKB
                        };

                        assign.receiver('asset', '', content);

                    }
                }
            } catch (error) {
                console.error('[Backend Error]: Failed to process bundle', error);
                failed++;
            };

            const outPath = options.dir || options.file || 'path detection failed';

            const pkg = {
                name: outPath.split(/[\\/]/).pop() || 'unknown',
                path: outPath,
                size: totalSize
            };

            assign.receiver('pkg', '', pkg);

            if (!isActive) return;
            const end = performance.now();

            // Wait for all AST analysis tasks to complete
            await Promise.allSettled(collectedPromises);

            console.log('collect length: ', collectedPromises.length);
            console.log('presave left: ', Object.keys(successList).length);

            // --- Trace Linkage & Report Generation ---
            // Ensure all analysis tasks are settled
            if (Object.values(successList).flat().length === collectedPromises.length) {

                // 2. Generate and Write Report
                console.log('collect length: ', collectedPromises.length);
                console.log('presave left: ', Object.keys(successList).length);
                console.log(Object.keys(successList));

                assign.receiver('other', '', { failList: failedList.map(p => ({ name: toolbox.trimFileName(p), path: p })) });
                assign.bundledTime++;
                console.log(`[Backend Report]: Analysis Results:`);

                assign.receiver('other', '', { fetchFailed: failed });

                if (!isActive) return;
                console.log('show registers: ', registerEntry);

                await assign.write(registerEntry.size, registerEntry, {root: config.root});
            }
        },

        closeBundle() {
        }
    };

};

export default {
    frontendPlugin,
    backendVitePlugin
};