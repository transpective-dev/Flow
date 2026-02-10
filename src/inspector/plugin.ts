// @ts-ignore - Vite types used for plugin interface
import type { Plugin } from "vite";
import { writeFile } from "node:fs";
import { resolve } from "node:path";
import { formAssign } from "./assign.ts";
import { randomUUID } from "node:crypto";

const assign = new formAssign;

import { analyzeCode } from "./analyzer.ts";
import { ast_paylaods } from "./interface.ts";
import toolbox from "../toolbox.ts";

const name = "flow-inspector";

// ── Build Type Detection (ported from beta) ──
// Determines whether the current Vite build is for Backend (Main/Preload) or Frontend (Renderer)

function isBackendBuild(cfg: any): boolean {
    if (!cfg) return false;
    if (cfg.command === 'serve') return false;
    if (cfg.build?.ssr) return true;
    if (cfg.build?.lib) return true;
    const target = cfg.build?.target;
    if (target) {
        const targets = Array.isArray(target) ? target : [target];
        if (targets.some((t: any) => {
            const low = String(t).toLowerCase();
            return low.includes('node') || low.includes('electron-main') || low.includes('electron-preload');
        })) {
            return true;
        }
    }
    if (cfg.build?.outDir && cfg.build.outDir.includes('electron')) return true;
    return false;
}

function isRendererBuild(cfg: any): boolean {
    if (!cfg) return false;
    // Dev mode is always renderer
    if (cfg.command === 'serve') return true;
    // Mutual exclusion with backend
    return !isBackendBuild(cfg);
}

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

// ── Backend Plugin (Vite) ──
// Uses Vite's transform/buildStart/closeBundle hooks.
// No NODE_OPTIONS, no esbuild patching, no ESM loader needed.
const backendVitePlugin = (): Plugin => {

    let start: number;
    let moduleCount: number = 0;
    let presave: { [key: string]: any[] } = {};
    let collectedPromises: Promise<any>[] = [];
    let config: any = null;
    let isActive: boolean = false;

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

        buildStart() {
            if (!isActive) return;
            console.log("[Backend Inspection]: Start (Vite)");
            start = performance.now();
            collectedPromises = [];
            presave['vite-entry'] = [];
        },

        // transform is called for every module — equivalent to esbuild's onLoad
        async transform(code, id) {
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

            const uniqueKey = randomUUID();
            moduleCount++;

            const analyzeTask = analyzeCode(code, payloads).then((ast) => {
                assign.receiver(uniqueKey, 'ast', 'vite-entry', ast);
                presave['vite-entry'].push(ast);
                return ast;
            });

            collectedPromises.push(analyzeTask);

            // return null = transparent, don't modify source
            return null;
        },

        async closeBundle() {
            if (!isActive) return;
            const end = performance.now();
            console.log(`[Backend Report]: End in ${end - start}ms`);
            console.log(`[Backend Report]: Modules count ${moduleCount}`);

            console.log('presave: ', collectedPromises);

            await Promise.allSettled(collectedPromises);

            if (Object.keys(presave).length > 0) {
                console.log(`[Backend Report]: Analysis Results:`);
                assign.show();
            }
        },
    };
};

export default {
    frontendPlugin,
    backendVitePlugin
};