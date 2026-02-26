/**
 * sourceMapPatch.ts — Monkey-patches all Vite plugin transform hooks
 * to intercept SourceMap generation. Captures per-file sourcemap size,
 * serialize time, plugin attribution, and mappings complexity.
 *
 * Called once from configResolved. Uses a guard flag to prevent double-wrapping.
 */

import toolbox from "../toolbox/converter.ts";

// Per-file sourcemap capture result
export interface SourceMapCapture {
    file: string;           // trimmed file name
    fileSize: string;       // human-readable serialized map size
    serializeTime: string;  // time to serialize the map (ms)
    pluginName: string;     // which plugin produced it
    mappingsLength: number; // complexity indicator
    rawBytes: number;       // raw byte count for comparison
}

// Global store: per-file we keep the LARGEST sourcemap (most impactful plugin)
const captures = new Map<string, SourceMapCapture>();

// Global WeakSet to track plugins uniquely by memory signature.
// This allows us to re-run interception safely for dynamically injected
// plugins during later build phases without leaking memory or double-wrapping.
const patchedTracker = new WeakSet<any>();

/**
 * Wraps every plugin's transform hook to intercept sourcemap output.
 * Safe to be called multiple times across build phases.
 */
export function patchPluginTransforms(
    plugins: any[],
    selfName: string    // our own plugin name to skip
): void {
    // Removed static global boolean guard.
    // We now rely on WeakSet fingerprinting per-plugin below.

    let patchCount = 0;

    for (const plugin of plugins) {
        if (!plugin || plugin.name === selfName) continue;

        // Memory signature check: avoids double-wrapping same instance
        // but permits hooking newly instantiated plugins in later phases.
        if (patchedTracker.has(plugin)) continue;
        patchedTracker.add(plugin);

        const pName = plugin.name || 'unknown-plugin';

        // 1. Wrap transform hook (Module-level sourcemaps)
        if (plugin.transform) {
            const originalTransform = plugin.transform;
            plugin.transform = async function (this: any, code: string, id: string) {
                const tStart = performance.now();
                const result = await originalTransform.call(this, code, id);

                if (result && result.map && !id.includes('node_modules')) {
                    try {
                        const serStart = performance.now();
                        const mapStr = typeof result.map === 'string' ? result.map : JSON.stringify(result.map);
                        const serTime = performance.now() - serStart;

                        const rawBytes = Buffer.byteLength(mapStr, 'utf8');
                        const trimmedFile = toolbox.trimFileName(id.replace(/\\/g, '/'));

                        const capture: SourceMapCapture = {
                            file: trimmedFile,
                            fileSize: toolbox.sizeConverter(rawBytes),
                            serializeTime: serTime.toFixed(2) + 'ms',
                            pluginName: pName,
                            mappingsLength: typeof result.map !== 'string' && result.map.mappings ? result.map.mappings.length : 0,
                            rawBytes
                        };

                        const existing = captures.get(trimmedFile);
                        if (!existing || rawBytes > existing.rawBytes) {
                            captures.set(trimmedFile, capture);
                        }
                    } catch (err) {
                        // ignore silent fails
                    }
                }
                return result;
            };
            patchCount++;
        }

        // 2. Wrap renderChunk hook (Chunk-level merged sourcemaps)
        if (plugin.renderChunk) {
            const originalRenderChunk = plugin.renderChunk;
            plugin.renderChunk = async function (this: any, code: string, chunk: any, options: any, meta: any) {
                const result = await originalRenderChunk.call(this, code, chunk, options, meta);

                if (result && result.map) {
                    try {
                        const serStart = performance.now();
                        const mapStr = typeof result.map === 'string' ? result.map : JSON.stringify(result.map);
                        const serTime = performance.now() - serStart;

                        const rawBytes = Buffer.byteLength(mapStr, 'utf8');
                        // chunk-level map name is usually the chunk file name
                        const trimmedFile = toolbox.trimFileName(chunk.fileName.replace(/\\/g, '/'));

                        const capture: SourceMapCapture = {
                            file: trimmedFile,
                            fileSize: toolbox.sizeConverter(rawBytes),
                            serializeTime: serTime.toFixed(2) + 'ms',
                            pluginName: pName,
                            mappingsLength: typeof result.map !== 'string' && result.map.mappings ? result.map.mappings.length : 0,
                            rawBytes
                        };

                        const existing = captures.get(trimmedFile);
                        if (!existing || rawBytes > existing.rawBytes) {
                            captures.set(trimmedFile, capture);
                        }
                    } catch (err) {
                        // ignore silent fails 
                    }
                }
                return result;
            };
            patchCount++;
        }
    }

    console.log(`[Flow SourceMap]: Patched ${patchCount} plugin hooks (transform/renderChunk).`);
}

/**
 * Returns all captured sourcemap data and clears the store.
 * Call this from generateBundle or writeEntry to flush results to assign.
 */
export function flushSourceMapCaptures(): SourceMapCapture[] {
    const results = Array.from(captures.values());
    captures.clear();
    console.log(`[Flow SourceMap]: Flushing ${results.length} sourcemap captures.`);
    return results;
}
