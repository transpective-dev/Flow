// @ts-ignore - Vite types used for plugin interface
import type { Plugin } from "vite";
import { writeFile, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { formAssign, diskRegisterEntries, diskReset, skippedActive } from "./assign.ts";

export const assign = new formAssign;

import { analyzeCode } from "./ast/analyzer.ts";
import { ast_paylaods, bundlePkg } from "./interface.ts";
import toolbox from "../toolbox/converter.ts";
import { isBackendBuild, isRendererBuild } from "../toolbox/backgroundChecker.ts";
import { patchPluginTransforms, flushSourceMapCaptures } from "./sourceMapPatch.ts";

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
/** Maps normalized entry path -> entry base name (e.g. 'main.ts') */
let entryNameMap: Map<string, string> = new Map();

export const reseter = (root?: string) => {
    registerEntry.clear();
    successList = {};
    failedList = [];
    collectedPromises = [];
    taskQueue = [];
    moduleCount = 0;
    entryNameMap = new Map();
    assign.reset();
    diskReset(root);
};

// ── Entry Owner Resolution (BFS via Rollup Module Graph) ──
// Traces a module's importer chain backwards to find which registered entry owns it.
// Uses BFS to handle deep dependency chains and circular imports safely.
function resolveEntryOwner(ctx: unknown, id: string): string | null {

    if (!toolbox.isPluginContext(ctx)) {
        return null;
    }

    const visited = new Set<string>();
    const queue = [id];

    while (queue.length > 0) {
        const current = queue.shift()!;
        if (visited.has(current)) continue;
        visited.add(current);

        // Check both original and normalized forms against registerEntry
        const normalized = current.replace(/\\/g, '/');
        if (registerEntry.has(normalized)) return current;
        if (registerEntry.has(current)) return current;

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

let failed = 0;
let taskQueue: { id: string, ctx: unknown, payloads: any }[] = [];

// ── Backend Plugin (Vite) ──
// Uses Vite's transform/buildStart/closeBundle hooks.
// No NODE_OPTIONS, no esbuild patching, no ESM loader needed.
const backendVitePlugin = (): Plugin => {

    let start: number;
    let end: number;

    let savePhase = [];

    let entryPath: string = 'unknown';

    let config: any = null;
    let isActive: boolean = false;

    let bundleStart: number = 0;
    const chunkTracker = new Map<string, number>();

    return {
        name: `${name}-backend`,

        // keep file status as original but compiled
        enforce: 'pre',

        configResolved(resolvedConfig) {

            config = resolvedConfig;

            isActive = isBackendBuild(config);

            console.log('[::debug] configResolved fired. isActive:', isActive, '| build.ssr:', config?.build?.ssr, '| command:', config?.command);

            if (isActive) {
                console.log('[Flow] ✅ Backend Plugin Activated');
                skippedActive(config, true);
            } else {
                console.log('[Flow] ⏭️ Backend Plugin Skipped (Renderer Build Detected)');
                // DUMP ENTIRE CONFIG TO FIGURE OUT THE VITE-PLUGIN-ELECTRON MAGIC
                try {
                    skippedActive(config, false);
                } catch (e) { console.error('[::debug error] ', e); }
            }

        },

        buildStart(options) {

            if (!isActive) return;

            console.log("[Backend Inspection]: Start (Vite)");

            // Monkey-patch all other plugins' transform & renderChunk hooks to capture SourceMap data
            // Done here in buildStart (instead of configResolved) to catch dynamically injected plugins
            patchPluginTransforms(config.plugins || [], `${name}-backend`);
            console.log('[::debug] buildStart options.input raw:', JSON.stringify(options.input));

            start = performance.now();
            const inputs: string[] = [];

            if (typeof options.input === 'string') {
                inputs.push(options.input);
            } else if (Array.isArray(options.input)) {
                inputs.push(...options.input);
            } else if (typeof options.input === 'object' && options.input !== null) {
                inputs.push(...Object.values(options.input));
            }

            console.log('[::debug] buildStart resolved inputs array:', inputs);

            // Register entries both in-memory and on-disk
            inputs.forEach(input => {
                const normalized = input.replace(/\\/g, '/');
                registerEntry.add(normalized);
                const baseName = toolbox.trimFileName(normalized) || normalized;
                entryNameMap.set(normalized, baseName);
            });

            if (inputs.length > 0) {
                diskRegisterEntries(inputs.map(i => i.replace(/\\/g, '/')));
            }

            console.log('[Flow]: Registered entries:', registerEntry);
            console.log('[Flow]: inputs', inputs);

            entryPath = inputs[0];

            assign.bundledTime++;

            taskQueue = [];
        },

        // transform is called for every module — equivalent to esbuild's onLoad
        async transform(code, id) {

            try {

                if (!isActive) return null;

                // skip node_modules
                if (id.includes('node_modules')) return null;

                // only target source files (allow query params like ?vue&type=script)
                if (!/\.(ts|js|tsx|jsx|vue)($|\?)/.test(id)) return null;

                const normalizedPath = id.replace(/\\/g, '/');

                const payloads: ast_paylaods = {
                    file: {
                        name: toolbox.trimFileName(normalizedPath),
                        path: normalizedPath,
                    }
                };

                moduleCount++;

                const wct_start = performance.now();
                const analyzeTask = analyzeCode(code, payloads).then((res) => {
                    const wct_end = performance.now();
                    const wct = wct_end - wct_start;
                    const act = typeof res._actMs === 'number' ? res._actMs : wct;
                    taskQueue.push({
                        id,
                        ctx: this,
                        payloads: { ...res, _spend: { act, wct, wait: wct - act } }
                    });
                });

                collectedPromises.push(analyzeTask);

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
            const firstModuleId = chunk.moduleIds[0];
            // 只记录首次调用（= 渲染开始时刻），不覆盖
            if (firstModuleId && !chunkTracker.has(firstModuleId)) {
                chunkTracker.set(firstModuleId, performance.now());
            }
            console.log('chunk Tracker: ', firstModuleId);
            return null;
        },

        // get bundle info
        async generateBundle(options, bundle) {

            let totalSize = 0;

            writeFileSync('./chunkTracker.json', JSON.stringify([options, bundle], null, 2));

            console.log('chunk tracking... ', chunkTracker);

            // 1. Initialize all known entries first so they are ready to receive broadcast data (chunks/assets/pkg)
            for (const ep of registerEntry) {
                const entryName = entryNameMap.get(ep) || toolbox.trimFileName(ep) || 'unknown';
                assign.initialize(ep);
            }

            try {
                for (const [fileName, asset] of Object.entries(bundle)) {

                    let send_c = null;

                    if (asset.type === 'chunk') {
                        console.log('chunk Tracker 0: ', asset.moduleIds[0]);
                        const chunkStartTime = chunkTracker.get(asset.moduleIds[0]);
                        const sizeInKB = Buffer.byteLength(asset.code, 'utf8') / 1024;

                        totalSize += sizeInKB;

                        // 渲染开始时刻由 renderChunk 首次记录，duration = 完成 - 开始
                        const chunkDuration = chunkStartTime
                            ? performance.now() - chunkStartTime
                            : 0;

                        const content = {
                            type: asset.type,
                            name: fileName,
                            size: sizeInKB, // number
                            renderSpend: chunkDuration, // number
                            disposeSpeed: chunkDuration ? sizeInKB / (chunkDuration / 1000) : 0 // number
                        };

                        send_c = content;

                    }

                    if (asset.type === 'asset') {

                        console.log('we are asset');

                        let sizeInKB = 0;

                        if (typeof asset.source === 'string') {
                            sizeInKB = Buffer.byteLength(asset.source, 'utf8') / 1024;
                        } else {
                            sizeInKB = asset.source.byteLength / 1024;
                        }

                        const content = {
                            type: asset.type,
                            name: fileName,
                            size: sizeInKB
                        };

                        send_c = content;

                    }


                    assign.receiver('content', '', send_c!);
                }
            } catch (error) {
                console.error('[Backend Error]: Failed to process bundle', error);
                failed++;
            };

            const outPath = options.dir || options.file || 'path detection failed';

            const pkg = {
                name: toolbox.trimFileName(outPath) || 'unknown',
                path: outPath,
                size: totalSize,
                generateSpend: performance.now() - bundleStart  // 仅统计 Bundle 生成阶段
            };

            assign.receiver('pkg', '', pkg);

            if (!isActive) return;

            // Wait for all async AST analysis tasks to finish
            // Done here in generateBundle (not closeBundle) to prevent lifecycle hook blocking
            await Promise.allSettled(collectedPromises);

            end = performance.now();

            savePhase.push(end - start);

            start = performance.now();

            console.log('[Flow generateBundle]: collectedPromises settled:', collectedPromises.length);

            for (let i of taskQueue) {
                let entry = 'unknown';
                let rawEntry = 'unknown';
                if (registerEntry.has(i.id)) {
                    entry = i.id;
                } else {
                    rawEntry = resolveEntryOwner(i.ctx, i.id) || entryPath;
                    entry = toolbox.trimFileName(rawEntry);
                }

                assign.initialize(rawEntry);
                assign.receiver('ast', entry, i.payloads);

                if (!successList[entry]) successList[entry] = [];
                successList[entry].push(i.payloads);
            }

            // Flush sourcemap captures and send to assign for per-file matching
            const smCaptures = flushSourceMapCaptures();
            if (smCaptures.length > 0) {
                assign.receiver('sourcemap', '', smCaptures);
                console.log('[Flow generateBundle]: SourceMap captures dispatched:', smCaptures.length);
            }

            console.log('[Flow generateBundle]: writing per-entry reports for entries:', Array.from(registerEntry));

            // Write one file per entry that was processed in this build
            for (const ep of registerEntry) {
                const entryName = entryNameMap.get(ep) || toolbox.trimFileName(ep) || 'unknown';
                await assign.writeEntry(entryName, {
                    root: config.root,
                    entrySpend: (performance.now() - start).toFixed(2) + 'ms',
                    totalProjectSpend: (performance.now() - start).toFixed(2) + 'ms'
                });
            }
        },

        writeBundle() {

            end = performance.now();

            savePhase.push(end - start);
            console.log('done at: ', savePhase, entryPath);
            // intentionally empty — all work moved to generateBundle to prevent lifecycle blocking
        }
    };

};

export default {
    frontendPlugin,
    backendVitePlugin
};

