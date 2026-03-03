import type { Report, bundle, Child, TraceDigest, arr } from "./interface.ts";
import { writeFileSync, mkdirSync, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import toolbox from '../toolbox/converter.ts';
import { buildFullTSCData, buildDefaultTSCData } from '../toolbox/diagnostics.ts';
import { parseTrace } from "./trace/trace_parser.mts";

// Using a fixed string for cross-process signal detection
export const successMsg = "[Flow Inspector]: Report generated successfully.";

// --- Disk Coordination Helpers ---
// Files written to <cwd>/.flow/ so multiple processes can share state.

let customRoot: string | null = null;
export const setFlowRoot = (root: string) => { customRoot = root; };
export const flowDir = () => join(customRoot || process.cwd(), '.flow');
const registeredEntriesPath = () => join(flowDir(), 'registered_entries.json');
const writtenCountPath = () => join(flowDir(), 'written_count.json');

export function skippedActive(config: any, status: boolean) {
    let dumpPath = join(flowDir(), 'config_dump_skipped.json');
    if (status) {
        dumpPath = join(flowDir(), 'config_dump_active.json');
    }
    writeFileSync(dumpPath, JSON.stringify({
        build: config?.build,
        define: config?.define,
        env: config?.env
    }, null, 2));
    console.log('[::debug] Dumped skipped config to', dumpPath);
}

function ensureFlowDir() {
    const dir = flowDir();
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
}

/** Merges new entries into the on-disk registered_entries list. */
export function diskRegisterEntries(entries: string[]) {
    ensureFlowDir();
    const path = registeredEntriesPath();
    let existing: string[] = [];
    try { existing = JSON.parse(readFileSync(path, 'utf8')); } catch { /* first write */ }
    const merged = Array.from(new Set([...existing, ...entries]));
    console.log('[::debug] diskRegisterEntries | existing:', existing, '| new:', entries, '| merged:', merged);
    writeFileSync(path, JSON.stringify(merged, null, 2));
}

/** Returns the expected total number of entries from disk. */
function diskGetExpectedTotal(): number {
    try { return (JSON.parse(readFileSync(registeredEntriesPath(), 'utf8')) as string[]).length; }
    catch { return 0; }
}

/** Increments disk written-count and returns new value. */
function diskIncrementWrittenCount(): number {
    ensureFlowDir();
    const path = writtenCountPath();
    let count = 0;
    try { count = JSON.parse(readFileSync(path, 'utf8')).count ?? 0; } catch { /* first write */ }
    count++;
    writeFileSync(path, JSON.stringify({ count }));
    return count;
}

/** Resets disk coordination files for a fresh build. Call before reseter(). */
export function diskReset(root?: string) {
    if (root) setFlowRoot(root);
    ensureFlowDir();
    console.log('[::debug] diskReset called — clearing registered_entries and written_count', customRoot);
    writeFileSync(registeredEntriesPath(), JSON.stringify([]));
    writeFileSync(writtenCountPath(), JSON.stringify({ count: 0 }));
}

let forms: Record<string, Report> = {};

// Backup store for AST diagnos data — keyed by fileName.
// This ensures diagnos is NEVER lost regardless of tsc receiver timing.
const diagnosBackup = new Map<string, { inst: any[], obj: any[] }>();

// report temp
let form: Report = {
    basic: {
        att: "",
    },
    entrypoint: {
        entrypoint: [],
        count: 0
    },
    bundles: {
        chunks: {},
        assets: 'no asset detected',
        summary: {
            name: "",
            path: "",
            filecount: 0,
            size: 0,
            fetchFailed: 0
        }
    },
    failedToInspect: {
        list: [],
        count: 0
    },
    bundle: {
        main: {} as Child,
        childs: [],
        analysis: {
            kinds: { JSF: 0, TSF: 0, NDM: 0, TSD: 0, VUE: 0, JSN: 0, VIN: 0, WEB: 0 },
            perfConcentration: 0,
            topImporters: [],
            aboveOfAverage: { percentage: 0, list: [] }
        }
    }
};


export class formAssign {

    public async initialize(entry: string) {
        const entryName = toolbox.trimFileName(entry);
        console.log('who initialized: ', entryName, entry);
        if (!forms[entryName]) {
            // Recommendation for cloning: 
            // - structuredClone() is the modern native way (Node 17+)
            // - JSON.parse(JSON.stringify(o)) is the classic way
            // - _.cloneDeep for libraries
            forms[entryName] = structuredClone(form);
        }

        const i = forms[entryName].entrypoint.entrypoint;
        i.includes(entry.replace(/\\/g, '/')) ? null : i.push(entry.replace(/\\/g, '/'));
        forms[entryName].entrypoint.count = i.length;
    }

    public receiver(from: 'ast' | 'tsc' | 'other' | 'pkg' | 'content' | 'sourcemap', entry: string, payloads: any) {

        const entryName = toolbox.trimFileName(entry);

        console.log('receiver entry: ', entryName);

        // If 'entryName' is empty string, broadcast the update to all actively known forms
        const targetForms = entryName ? [forms[entryName]] : Object.values(forms);

        targetForms.forEach(f => {
            if (!f) return;

            switch (from) {
                case 'ast':

                    console.log('we are in receiver!');

                    const childPayload: Child = {
                        fileName: payloads.fileName || undefined,
                        filePath: payloads.filePath || undefined,
                        kind: payloads.kind || undefined,
                        lines: payloads.lines || undefined,
                        fileSize: payloads.fileSize || undefined,
                        spend: payloads._spend
                            ? { wct: payloads._spend.wct }
                            : { wct: 0 },
                        sourceMap: { fileSize: '0 B', serializeTime: '0ms', pluginName: 'unknown', mappingsLength: 0 },
                        imports: payloads.imports || [],
                        diagnostics: { tsc: buildDefaultTSCData() },
                        diagnos: payloads.diagnos
                    } as Child & { diagnos: any };

                    // Backup diagnos to failsafe store (keyed by fileName)
                    if (payloads.diagnos && childPayload.fileName) {
                        diagnosBackup.set(childPayload.fileName, {
                            inst: [...(payloads.diagnos.inst || [])],
                            obj: [...(payloads.diagnos.obj || [])]
                        });
                        console.log(`[Flow Backup]: Saved diagnos for ${childPayload.fileName} (inst: ${payloads.diagnos.inst?.length || 0}, obj: ${payloads.diagnos.obj?.length || 0})`);
                    }

                    if (entryName === childPayload.fileName) {
                        f.bundle.main = childPayload;
                    } else {
                        f.bundle.childs.push(childPayload);
                    }

                    break;
                case 'tsc':

                    console.log('here is tsc!');
                    // payloads: TraceDigest[] — per-file digest with all trace data
                    if (!Array.isArray(payloads)) return;

                    console.log('[::debug] TraceDigest received, count:', payloads.length);

                    try {
                        payloads.forEach((trace: TraceDigest) => {
                            const traceFileName = trace.file;
                            if (!traceFileName) return;

                            const currentBundle = f.bundle;

                            // Match and populate main entry
                            if (currentBundle.main?.fileName === traceFileName) {
                                console.log('[::debug] Matched main:', traceFileName);
                                currentBundle.main.diagnostics.tsc = buildFullTSCData(trace, currentBundle.main);
                                // Do NOT delete diagnos here — final sweep in writeEntry handles cleanup
                            }

                            // Match and populate child files
                            const target = currentBundle.childs.find((c: any) => c.fileName === traceFileName);
                            if (target) {
                                console.log('[::debug] Matched child:', traceFileName);
                                target.diagnostics.tsc = buildFullTSCData(trace, target);
                                // Do NOT delete diagnos here — final sweep in writeEntry handles cleanup
                            }
                        });
                    } catch (error) {
                        console.error('[Flow Trace]: Error applying diagnostics:', error);
                    }

                    break;
                case 'sourcemap':
                    console.log('here is sourcemap!');
                    if (!Array.isArray(payloads)) return;
                    console.log('[::debug] SourceMapCapture received, count:', payloads.length);

                    try {
                        payloads.forEach((capture) => {
                            const smFileName = capture.file;
                            if (!smFileName) return;

                            const currentBundle = f.bundle;

                            // Match and populate main entry
                            if (currentBundle.main?.fileName === smFileName) {
                                console.log('[::debug] Matched main sourcemap:', smFileName);
                                currentBundle.main.sourceMap = {
                                    fileSize: capture.fileSize,
                                    serializeTime: capture.serializeTime,
                                    pluginName: capture.pluginName,
                                    mappingsLength: capture.mappingsLength
                                };
                            }

                            // Match and populate child files
                            const target = currentBundle.childs.find((c: any) => c.fileName === smFileName);
                            if (target) {
                                console.log('[::debug] Matched child sourcemap:', smFileName);
                                target.sourceMap = {
                                    fileSize: capture.fileSize,
                                    serializeTime: capture.serializeTime,
                                    pluginName: capture.pluginName,
                                    mappingsLength: capture.mappingsLength
                                };
                            }
                        });
                    } catch (error) {
                        console.error('[Flow SourceMap]: Error applying sourcemap captures:', error);
                    }
                    break;
                case 'pkg':
                    f.bundles.summary.name = payloads.name;
                    f.bundles.summary.path = payloads.path;

                    const newSize = (f.bundles.summary.size as number) + payloads.size;

                    f.bundles.summary.size = newSize;
                    break;
                case 'other':
                    if (payloads.fetchFailed) {
                        f.bundles.summary.fetchFailed ? f.bundles.summary.fetchFailed += payloads.fetchFailed : f.bundles.summary.fetchFailed = payloads.fetchFailed;
                    };

                    if (payloads.failList) {
                        f.failedToInspect.list = payloads.failList;
                        f.failedToInspect.count = payloads.failList.length;
                    }
                    break;
                case 'content':
                    console.dir(`we are in content!:  ${payloads.type}`, { depth: null });
                    if (payloads.type === 'chunk') {
                        // Plugin now sends raw numbers, we format them here for chunks if needed, 
                        // BUT chunks definition in interface is strings. 
                        // So we format it back to string for consistency with existing chunk interface
                        f.bundles.chunks[payloads.name] = {
                            ...payloads,
                            size: payloads.size.toFixed(2) + 'KB',
                            renderSpend: payloads.renderSpend.toFixed(2) + 'ms',
                        };

                        console.log('payloads: ', payloads);

                        console.log('received chunks');
                    } else if (payloads.type === 'asset') {
                        console.log('we are in asset, payload: ', payloads);
                        const asset = f.bundles.assets;

                        if (asset !== 'no asset detected') {
                            // 1. Accumulate Values
                            asset.filecount++;
                            asset.filesize = (asset.filesize as number) + payloads.size;

                            // 2. Update Top 3 (Rolling Leaderboard)
                            const updateTop3 = (category: 'size', key: string, value: number) => {
                                const params = {
                                    size: 'KB'
                                };

                                if (!asset.upperEchelon) asset.upperEchelon = { size: {} };
                                if (!asset.upperEchelon[category]) asset.upperEchelon[category] = {};

                                const target = asset.upperEchelon[category];
                                const arr = Object.entries(target).map(([k, v]) => ({ key: k, value: parseFloat(v as string) }));

                                arr.push({ key, value });
                                arr.sort((a, b) => b.value - a.value); // Descending
                                if (arr.length > 3) arr.pop(); // Keep top 3

                                // Reconstruct object
                                const newObj: any = {};
                                arr.forEach(item => newObj[item.key] = item.value.toFixed(2) + params[category]);
                                asset.upperEchelon[category] = newObj;
                            };

                            updateTop3('size', payloads.name, payloads.size);
                        }
                        console.log('Finished updating asset for form: ', entryName);
                    }
                    break;
            }
        });
    }

    public bundledTime = 0;

    public async checkNoMore(currentBundleTime: number) {
        await new Promise((resolve) => setTimeout(() => resolve(''), 1000));
        console.log('let me see: ', this.bundledTime, currentBundleTime)
        if (this.bundledTime === currentBundleTime && this.generated.size === this.bundledTime) return console.log(successMsg);
    }

    public reset() {
        forms = {}; // Clear all isolated forms
        diagnosBackup.clear();
        this.bundledTime = 0;
    }

    public generated = new Set<string>();

    /**
     * Writes a JSON report for a single entry and coordinates cross-process completion.
     * Emits successMsg to stdout when all entries across all processes have been written.
     */
    public async writeEntry(entryName: string, payloads: { root: string; entrySpend?: string; totalProjectSpend?: string }) {

        const sweepData = forms[entryName];
        // Run TSC trace analysis before writing

        console.log('::checker1');

        const childsArr = (() => {

            const arr: arr = {};

            if (sweepData) {
                const allChildren = [sweepData.bundle.main, ...sweepData.bundle.childs].filter(Boolean);
                for (const child of allChildren) {
                    if (child.filePath && child.imports.length > 0) {

                        const name: string = child.filePath.toString();

                        const imports: { [key: string]: number } = {};
                        for (const imp of child.imports) {
                            imports[imp.name.toString()] = 0;
                        }
                        arr[name] = imports;

                    }
                }
            }
            return arr;
        })();

        console.log('here is childsArr: ', JSON.stringify(childsArr));

        try {
            console.log('[Flow Trace]: Starting TSC Trace analysis...');
            const traceResults = await parseTrace(payloads.root, childsArr);
            if (traceResults && traceResults.length > 0) {
                this.receiver('tsc', '', traceResults);
                console.log('[Flow Trace]: Trace integrated successfully.');
            } else {
                console.log('[Flow Trace]: No trace data (acceptable).');
            }
        } catch (e) {
            console.log('[Flow Trace]: trace generate failed by: ', e);
        }
        console.log('::checker2');

        // ── Final Unconditional Sweep ──
        // Ensures EVERY child has populated upperEchelon in diagnostics.tsc.
        // Uses diagnosBackup (set during AST receiver) as the authoritative source.
        // This fires regardless of whether tsc receiver matched the file or not.
        if (sweepData) {
            const allChildren = [sweepData.bundle.main, ...sweepData.bundle.childs].filter(Boolean);
            let rebuilt = 0;
            for (const child of allChildren) {
                const ue = child.diagnostics?.tsc?.instDiagnostics?.upperEchelon;
                const ueObj = child.diagnostics?.tsc?.objectDiagnostics?.upperEchelon;
                const hasEmptyUE = (!ue || ue.length === 0) && (!ueObj || ueObj.length === 0);

                // Restore diagnos from backup if the child lost it
                if (hasEmptyUE && child.fileName && diagnosBackup.has(child.fileName)) {
                    const backup = diagnosBackup.get(child.fileName)!;
                    // Inject backup into child so buildFullTSCData can read it
                    (child as any).diagnos = backup;
                }

                // Rebuild TSCData if UE is still empty and we have diagnos data
                if (hasEmptyUE && (child as any)?.diagnos) {
                    // Preserve any existing trace durations already set by tsc receiver
                    const existing = child.diagnostics?.tsc;
                    const patchTrace = {
                        file: child.fileName || '',
                        checkDuration: existing?.total?.att ? parseFloat(existing.total.att) : 0,
                        parseDuration: 0,
                        bindDuration: 0,
                        emitDuration: 0,
                        totalDuration: existing?.total?.wcl ? parseFloat(existing.total.wcl) : 0,
                        traceInstantiations: existing?.resolution?.Events?.inst || 0,
                        instantiateTypeCount: 0,
                        unions: existing?.resolution?.union?.aboveAvg?.list?.map((u: any) => ({
                            root: u.root, count: u.count, linenum: u.linenum || 0
                        })) || []
                    };
                    child.diagnostics.tsc = buildFullTSCData(patchTrace, child);
                    rebuilt++;
                    console.log(`[Flow Sweep]: Rebuilt TSCData for ${child.fileName}`);
                }

                // Cleanup: remove diagnos from final output
                (child as any).diagnos = undefined;
            }
            console.log(`[Flow Sweep]: ${rebuilt}/${allChildren.length} children rebuilt, ${diagnosBackup.size} backups available`);

            // Severity score helpers — higher score = more severe = ranked first (descending)
            const instScore = (x: any): number =>
                (x.entropyLevel?.rawPoint ?? 0) * 3 +
                (x.spend ?? 0) * 1 +
                (x.types?.count ?? 0) * 1;

            const objScore = (x: any): number =>
                (x.entropyLevel?.rawPoint ?? 0) * 3 +
                (x.estFields ?? 0) * 2 +
                (x.spend ?? 0) * 1 +
                (x.types?.count ?? 0) * 1;

            const otherScore = (x: any): number =>
                (x.spend ?? 0) * 1 +
                (x.types?.count ?? 0) * 1;

            sweepData.bundle.childs.forEach((child: any) => {

                child.diagnostics.tsc.instDiagnostics.upperEchelon =
                    child.diagnostics.tsc.instDiagnostics.upperEchelon
                        .sort((a: any, b: any) => instScore(b) - instScore(a))
                        .slice(0, 3);

                child.diagnostics.tsc.objectDiagnostics.upperEchelon =
                    child.diagnostics.tsc.objectDiagnostics.upperEchelon
                        .sort((a: any, b: any) => objScore(b) - objScore(a))
                        .slice(0, 3);

                child.diagnostics.tsc.otherDiagnostics.upperEchelon =
                    child.diagnostics.tsc.otherDiagnostics.upperEchelon
                        .sort((a: any, b: any) => otherScore(b) - otherScore(a))
                        .slice(0, 3);
            });

        }

        // Set entrypoint metadata from the specific isolated form
        console.log(entryName);
        console.log(forms);
        const entryData = forms[entryName];
        if (!entryData) {
            console.warn(`[Flow Inspector] ⚠️ No data found for entry: ${entryName}, skipping write.`);
            return;
        }

        // Attach timing metadata before writing
        if (payloads.totalProjectSpend) {
            entryData.basic.att = payloads.totalProjectSpend;
        }

        entryData.bundles.summary.filecount = entryData.bundles.assets !== 'no asset detected' ? entryData.bundles.assets.filecount : 0 + Object.keys(entryData.bundles.chunks).length;

        // Sanitize entry name for safe filename
        const safeName = entryName.replace(/[^a-zA-Z0-9_\-.]/g, '_').replace(/_{2,}/g, '_');
        const dumpPath = join(customRoot || process.cwd(), '.flow', 'entries', `flow-report-${safeName}.json`);
        console.log('dumpPath: ', dumpPath);

        if (this.generated.has(dumpPath)) {

        } else {
            writeFileSync(dumpPath, JSON.stringify(entryData, null, 2));
            this.generated.add(dumpPath);
            console.log(`[Flow Inspector]: Written entry report → ${dumpPath}`);
        };

        // Coordinate completion across all processes via disk
        const written = diskIncrementWrittenCount();
        const expected = diskGetExpectedTotal();

        console.log(`[Flow Inspector]: Progress ${written}/${expected} entries written.`);

        if (written >= expected && expected > 0) {
            const currentBundleTime = this.bundledTime;

            if (this.bundledTime === currentBundleTime) {
                this.checkNoMore(currentBundleTime);
            } else {
                console.log(`[Flow Inspector]: Build restarted during wait (${currentBundleTime} -> ${this.bundledTime}), aborting exit signal.`);
            }

        }
    }
}
