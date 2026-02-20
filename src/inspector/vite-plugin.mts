// ============================================================
// Flow Vite Plugin — Unified Entry Point
// ============================================================
// This is the file that gets injected into Vite's config by proxy-loader.
// It dynamically imports the actual plugin logic from plugin.mjs at startup.
//
// By using Top-level Await, we ensure that 'plugin' is resolved before
// the 'flow' function is called, keeping it synchronous and compatible
// with all injection strategies.
// ============================================================

import { pathToFileURL } from 'node:url';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

// Derive __dirname in ESM
const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// Dynamic import with Top-level Await (ESM Standard)
const pluginUrl = pathToFileURL(join(__dirname, 'plugin.mjs')).href;
const pluginModule = await import(pluginUrl);
const plugin = pluginModule.default;

/**
 * Combined Flow Plugin Entry
 * Returns both frontend and backend Vite plugins.
 * Synchronous to ensure compatibility with Vite's config initialization.
 */
export default function flow() {
    console.log('[Flow Plugin] Initializing...');
    if (!plugin) {
        console.error('[Flow Plugin] ❌ Plugin logic not found or improperly exported.');
        return [];
    }
    return [
        plugin.frontendPlugin(),
        plugin.backendVitePlugin()
    ];
}
