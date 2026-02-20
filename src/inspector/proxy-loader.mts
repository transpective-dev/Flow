// ============================================================
// Flow Proxy Loader — Node.js Loader Hooks (ESM)
// ============================================================
//
// Ported from flow-beta's stable implementation.
// This file is loaded via `NODE_OPTIONS=--import proxy-loader.mjs`
// and intercepts Vite's source code at load time to inject Flow plugins.
//
// 3 injection strategies:
//   A. resolveConfig wrapper (most robust)
//   B. defineConfig function body patch (legacy fallback)
//   C. defineConfig re-export patch (edge case)
// ============================================================

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { register } from 'node:module';
import { isMainThread } from 'node:worker_threads';

// Node 20.6+ requires explicit registration via register()
// Only call register() in the MAIN thread of each process.
// The hooks themselves run in a separate persistent thread.
if (isMainThread && typeof register === 'function') {
    register(import.meta.url);
}


// ── Package Detection ──
// Cache to avoid repeated filesystem lookups
const packageCache = new Map<string, string | null>();

function getPackageName(filePath: string): string | null {
    const startDir = path.dirname(filePath);
    if (packageCache.has(startDir)) return packageCache.get(startDir)!;

    try {
        let dir = startDir;
        while (dir !== path.dirname(dir)) {
            const pkgPath = path.join(dir, 'package.json');
            if (fs.existsSync(pkgPath)) {
                const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf-8'));
                const name = pkg.name || null;
                packageCache.set(startDir, name);
                return name;
            }
            dir = path.dirname(dir);
        }
    } catch {
        // fall through
    }
    packageCache.set(startDir, null);
    return null;
}


// ── Loader Hook: load() ──
// Intercepts every module load. Filters to vite package only.
// When a target function is found, surgically modifies the source in memory.

export async function load(url: string, context: any, nextLoad: any) {
    const result = await nextLoad(url, context);

    // Only intercept .js and .mjs files
    if (!url.endsWith('.js') && !url.endsWith('.mjs')) return result;

    const filePath = fileURLToPath(url);
    const pkgName = getPackageName(filePath);

    // Only target the 'vite' package
    if (!pkgName || pkgName !== 'vite') {
        return result;
    }

    const fileName = path.basename(filePath);
    console.log(`[Flow Loader] 🔎 Inspecting Vite file: ${fileName}`);

    let code = result.source.toString();

    // ============================================================
    // Strategy A: resolveConfig (Most Robust — Wrapper Injection)
    // Matches: `async function resolveConfig(` with optional export
    // ============================================================
    const resolveConfigPattern = /(?:export\s+)?async\s+function\s+resolveConfig\s*\(/;

    if (resolveConfigPattern.test(code)) {
        console.log(`[Flow Proxy] 🎯 Found resolveConfig in ${fileName}`);
        const pluginPath = process.env.FLOW_PLUGIN_PATH || '';
        const importStmt = `import _flowPlugin from '${pluginPath.replace(/\\/g, '/')}';\n`;

        // Rename original function
        let newCode = code.replace(
            resolveConfigPattern,
            'async function _flow_original_resolveConfig('
        );

        // Append wrapper that injects our plugins before delegating
        const wrapper = `
// [Flow Injected Wrapper]
export async function resolveConfig(inlineConfig, command, defaultMode, ...args) {
    try {
        if (inlineConfig && typeof inlineConfig === 'object') {
            if (!inlineConfig.plugins) inlineConfig.plugins = [];
            if (typeof _flowPlugin === 'function') {
                const plugins = _flowPlugin();
                if (Array.isArray(plugins)) {
                     inlineConfig.plugins.push(...plugins);
                }
            }
        }
    } catch (e) {
        console.error('[Flow Proxy] ⚠️ Injection error:', e);
    }
    console.log('[Flow Proxy] check _flowPlugin: ', typeof _flowPlugin);
    return _flow_original_resolveConfig(inlineConfig, command, defaultMode, ...args);
}
`;
        newCode = importStmt + newCode + wrapper;
        console.log(`[Flow Proxy] 🚀 Injection Applied (resolveConfig) to ${fileName}`);
        return { ...result, source: newCode };
    }


    // ============================================================
    // Strategy B: defineConfig Function Body (Legacy Fallback)
    // Matches: `function defineConfig(config) { return config; }`
    // ============================================================
    const functionDefineConfigPattern = /\bfunction\s+defineConfig\s*\(\s*(\w+)\s*\)\s*\{[\s\r\n]*return\s+\1\s*;?[\s\r\n]*\}/;
    const funcMatch = code.match(functionDefineConfigPattern);

    if (funcMatch) {
        console.log(`[Flow Proxy] 🎯 Found defineConfig (Pattern B) in ${fileName}`);
        const pluginPath = process.env.FLOW_PLUGIN_PATH || '';
        const paramName = funcMatch[1];
        const importStmt = `import _flowPlugin from '${pluginPath.replace(/\\/g, '/')}';\n`;

        const newFunctionBody = `function defineConfig(${paramName}) {
    try {
        if (${paramName} && typeof ${paramName} === 'object') {
            if (!${paramName}.plugins) ${paramName}.plugins = [];
            if (typeof _flowPlugin === 'function') {
                ${paramName}.plugins.push(..._flowPlugin());
            }
        }
    } catch (_e) { }
    return ${paramName};
}`;
        const newCode = importStmt + code.replace(funcMatch[0], newFunctionBody);
        console.log(`[Flow Proxy] 🚀 Injection Applied (defineConfig-B) to ${fileName}`);
        return { ...result, source: newCode };
    }

    // ============================================================
    // Strategy C: defineConfig Re-export (Edge Case)
    // Matches: `import { X as defineConfig } from '...'` + `export { defineConfig }`
    // ============================================================
    const importDefineConfigPattern = /import\s*\{[^}]*\b(\w+)\s+as\s+defineConfig\b[^}]*\}\s*from\s*(['"])([^'"]+)\2/;
    const exportDefineConfigPattern = /export\s*\{[^}]*\bdefineConfig\b[^}]*\}/;
    const importMatch = code.match(importDefineConfigPattern);

    if (importMatch && exportDefineConfigPattern.test(code)) {
        console.log(`[Flow Proxy] 🎯 Found defineConfig (Pattern C) in ${fileName}`);
        const [fullImport, internalAlias] = importMatch;
        const pluginPath = process.env.FLOW_PLUGIN_PATH || '';

        let newCode = `import _flowPlugin from '${pluginPath.replace(/\\/g, '/')}';\n` + code;

        // Remove original export of defineConfig
        newCode = newCode.replace(/(\bexport\s*\{[^}]*)\bdefineConfig\b\s*,?\s*/g, '$1').replace(/,(\s*\})/g, '$1');

        const wrappedExport = `
export function defineConfig(config) {
    try {
        if (config && typeof config === 'object') {
            config.plugins = config.plugins || [];
            if (typeof _flowPlugin === 'function') {
                config.plugins.push(..._flowPlugin());
            }
        }
    } catch (_e) {}
    return ${internalAlias}(config);
}
`;
        newCode += wrappedExport;
        console.log(`[Flow Proxy] 🚀 Injection Applied (defineConfig-C) to ${fileName}`);
        return { ...result, source: newCode };
    }

    return result;
}
