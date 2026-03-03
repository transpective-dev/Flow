import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { generator } from "./trace_generator.ts";
import toolbox from "../../toolbox/converter.ts";
import type { TraceDigest, TraceUnionEntry } from "../interface.ts";

// Raw trace event shape from TSC's --generateTrace output
interface Trace {
    name: string;
    cat: string;
    ph: string;
    ts: number;
    dur?: number;
    args?: {
        path?: string;
        fileName?: string;
        sourceId?: number;
        targetId?: number;
        [key: string]: any;
    };
}

// Shape of entries in types.json
interface TypeEntry {
    id: number;
    intrinsicName?: string;
    unionTypes?: number[];
    display?: string;
    firstDeclaration?: {
        path?: string;
        start?: { line: number; character: number };
    };
    [key: string]: any;
}

const gen = new generator();

// Target event names we extract from trace.json
const DURATION_EVENTS = ['checkSourceFile', 'parseSourceFile', 'bindSourceFile', 'emitSourceFile'] as const;
type DurationEventName = typeof DURATION_EVENTS[number];

// Maps event name -> TraceDigest duration field name
const EVENT_TO_FIELD: Record<DurationEventName, keyof Pick<TraceDigest, 'checkDuration' | 'parseDuration' | 'bindDuration' | 'emitDuration'>> = {
    checkSourceFile: 'checkDuration',
    parseSourceFile: 'parseDuration',
    bindSourceFile: 'bindDuration',
    emitSourceFile: 'emitDuration'
};

/**
 * Ensures a TraceDigest entry exists in the map for the given file.
 * Returns the existing or newly created entry.
 */
function ensureDigest(map: Map<string, TraceDigest>, file: string): TraceDigest {
    const trimmed = toolbox.trimFileName(file.replace(/\\/g, '/'));
    let digest = map.get(trimmed);
    if (!digest) {
        digest = {
            file: trimmed,
            checkDuration: 0,
            parseDuration: 0,
            bindDuration: 0,
            emitDuration: 0,
            totalDuration: 0,
            traceInstantiations: 0,
            instantiateTypeCount: 0,
            unions: []
        };
        map.set(trimmed, digest);
    }
    return digest;
}

export const parseTrace = async (root: string): Promise<TraceDigest[]> => {

    if (!root) {
        throw new Error("[Flow Trace]: Root path is required");
    }

    console.log('[Flow Trace]: Entering parseTrace...');

    try {
        console.log('[Flow Trace]: Generating trace...');
        const traceFolder = await gen.runProve(root); // get sandbox path
        console.log('[Flow Trace]: Trace folder created:', traceFolder);

        // ── Step 1: Parse trace.json ──────────────────────────────────────────
        const traceFilePath = join(traceFolder, 'trace.json');
        console.log('[Flow Trace]: Reading trace file...');
        const traceContent = await readFile(traceFilePath, 'utf8');
        const cleanTrace = traceContent.replace(/[\x00-\x1F\x7F]/g, '');
        const events: Trace[] = JSON.parse(cleanTrace);

        console.log(`[Flow Trace]: Processing ${events.length} events...`);

        const digestMap = new Map<string, TraceDigest>();

        // File context stack: tracks which file is currently being checked.
        // Pushed on checkSourceFile 'B', popped on checkSourceFile 'E'.
        // Used to attribute events like structuredTypeRelatedTo that lack their own path.
        const fileStack: string[] = [];

        // B/E stacks per event name for duration calculation
        const stacks: Record<string, Trace[]> = {};
        for (const name of DURATION_EVENTS) stacks[name] = [];

        for (const event of events) {

            // ── Duration events (check/parse/bind/emit) ──
            if (DURATION_EVENTS.includes(event.name as DurationEventName)) {
                const fieldKey = EVENT_TO_FIELD[event.name as DurationEventName];

                if (event.ph === 'B') {
                    // Begin event: push onto stack
                    stacks[event.name].push(event);

                    // Maintain file context stack for checkSourceFile
                    if (event.name === 'checkSourceFile') {
                        const fp = event.args?.path || event.args?.fileName || '';
                        if (fp) fileStack.push(fp);
                    }

                } else if (event.ph === 'E') {
                    // End event: pop from stack, calculate duration
                    const startEvent = stacks[event.name].pop();
                    if (startEvent) {
                        const filePath = event.args?.path || event.args?.fileName || startEvent.args?.path || '';
                        const durationMs = (event.ts - startEvent.ts) / 1000;
                        const digest = ensureDigest(digestMap, filePath);
                        digest[fieldKey] += parseFloat(durationMs.toFixed(2));
                    }

                    // Pop file context stack for checkSourceFile
                    if (event.name === 'checkSourceFile' && fileStack.length > 0) {
                        fileStack.pop();
                    }

                } else if (event.ph === 'X') {
                    // Complete event (self-contained): use dur directly
                    const filePath = event.args?.path || event.args?.fileName || '';
                    const durationMs = (event.dur || 0) / 1000;
                    const digest = ensureDigest(digestMap, filePath);
                    digest[fieldKey] += parseFloat(durationMs.toFixed(2));
                }

                continue;
            }

            // ── Type instantiation events ──
            // structuredTypeRelatedTo indicates a type comparison operation.
            // These events usually lack path/fileName in args — use fileStack for attribution.
            if (event.name === 'structuredTypeRelatedTo') {
                const filePath = event.args?.path || event.args?.fileName
                    || (fileStack.length > 0 ? fileStack[fileStack.length - 1] : '');
                if (filePath) {
                    const digest = ensureDigest(digestMap, filePath);
                    digest.traceInstantiations++;
                }
                continue;
            }

            // instantiateType indicates the compiler is instantiating a generic type.
            // Same fileStack fallback strategy as structuredTypeRelatedTo.
            if (event.name === 'instantiateType') {
                const filePath = event.args?.path || event.args?.fileName
                    || (fileStack.length > 0 ? fileStack[fileStack.length - 1] : '');
                if (filePath) {
                    const digest = ensureDigest(digestMap, filePath);
                    digest.traceInstantiations++;
                    digest.instantiateTypeCount++;
                }
                continue;
            }

            // resolveModuleName: fired when TSC resolves an import path.
            // args.containingFile = the file doing the import
            // args.moduleName     = the module string (matches ImportItem.name exactly)
            // ph is always 'X' (complete event with dur)
            if (event.name === 'resolveModuleName' && event.ph === 'X') {
                console.log('here is event: ', event);
                const containingFile = event.args?.containingFile || '';
                const moduleName = event.args?.moduleName || '';
                if (containingFile && moduleName) {
                    const digest = ensureDigest(digestMap, containingFile);
                    if (!digest.importResolveTimes) digest.importResolveTimes = {};
                    const prevMs = digest.importResolveTimes[moduleName] ?? 0;
                    digest.importResolveTimes[moduleName] = parseFloat(
                        (prevMs + (event.dur || 0) / 1000).toFixed(3)
                    );
                }
                continue;
            }
        }

        // Calculate totalDuration for each digest
        for (const digest of digestMap.values()) {
            digest.totalDuration = parseFloat(
                (digest.checkDuration + digest.parseDuration + digest.bindDuration + digest.emitDuration).toFixed(2)
            );
        }

        console.log(`[Flow Trace]: Extracted ${digestMap.size} file digests from trace events.`);

        // ── Step 2: Parse types.json for union info ──────────────────────────
        const typesFilePath = join(traceFolder, 'types.json');
        try {
            const typesContent = await readFile(typesFilePath, 'utf8');
            const cleanTypes = typesContent.replace(/[\x00-\x1F\x7F]/g, '');
            const types: TypeEntry[] = JSON.parse(cleanTypes);

            console.log(`[Flow Trace]: Processing ${types.length} type entries from types.json...`);

            let unionCount = 0;

            // Build a fast lookup map for recursive searching
            const typeMap = new Map<number, TypeEntry>();
            for (const t of types) {
                typeMap.set(t.id, t);
            }

            // Recursive helper to hunt down the origin file of a dynamic union
            function findDeclarationPath(targetId: number, visited = new Set<number>()): string | undefined {
                if (visited.has(targetId)) return undefined;
                visited.add(targetId);

                const t = typeMap.get(targetId);
                if (!t) return undefined;

                if (t.firstDeclaration?.path) {
                    return t.firstDeclaration.path;
                }

                // If no direct path, hunt through its members or recursion target
                if (t.recursionId) {
                    const rPath = findDeclarationPath(t.recursionId, visited);
                    if (rPath) return rPath;
                }

                if (t.unionTypes && t.unionTypes.length > 0) {
                    for (const uId of t.unionTypes) {
                        const uPath = findDeclarationPath(uId, visited);
                        if (uPath) return uPath;
                    }
                }

                // For alias or intersections
                if (t.aliasTypeArguments) {
                    for (const aId of t.aliasTypeArguments) {
                        const aPath = findDeclarationPath(aId, visited);
                        if (aPath) return aPath;
                    }
                }

                return undefined;
            }

            for (const t of types) {
                // Only interested in union types
                if (!t.flags || !t.flags.includes("Union")) continue;

                unionCount++;
                const memberCount = t.unionTypes ? t.unionTypes.length : 0;

                // For dynamic unions, firstDeclaration often falls off. We must hunt it down.
                const declPath = findDeclarationPath(t.id);
                if (!declPath) continue;

                const digest = ensureDigest(digestMap, declPath);

                const entry: TraceUnionEntry = {
                    root: t.display || t.intrinsicName || `type#${t.id}`,
                    count: memberCount,
                    linenum: t.firstDeclaration?.start?.line || 0
                };
                digest.unions.push(entry);
            }

            console.log(`[Flow Trace]: Found ${unionCount} union types in types.json.`);

        } catch (typesErr) {
            // types.json may not exist in all configs — this is acceptable
            console.log('[Flow Trace]: types.json not found or failed to parse (acceptable):', typesErr);
        }

        // ── Step 3: Sort by checkDuration descending & export ────────────────
        const results = Array.from(digestMap.values())
            .sort((a, b) => b.checkDuration - a.checkDuration);

        // Dump debug file for human verification before Phase 3
        try {
            toolbox.dumpDebugJSON(root, 'trace_digest_debug.json', results);
        } catch (dumpErr) {
            console.warn('[Flow Trace]: Failed to dump debug file:', dumpErr);
        }

        await gen.cleanup();
        return results;

    } catch (e) {
        console.error('[Flow Trace Error]: Execution failed', e);
        await gen.cleanup();
        throw e;
    }
};
