import type { Report, bundle, Child } from "./interface.ts";
import { writeFileSync, mkdirSync, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import toolbox from '../toolbox/converter.ts';
import { parseTrace } from "./trace_parser.mts";

// Using a fixed string for cross-process signal detection
export const successMsg = "[Flow Inspector]: Report generated successfully.";

// --- Disk Coordination Helpers ---
// Files written to <cwd>/.flow/ so multiple processes can share state.

const flowDir = () => join(process.cwd(), '.flow');
const registeredEntriesPath = () => join(flowDir(), 'registered_entries.json');
const writtenCountPath = () => join(flowDir(), 'written_count.json');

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
export function diskReset() {
    ensureFlowDir();
    writeFileSync(registeredEntriesPath(), JSON.stringify([]));
    writeFileSync(writtenCountPath(), JSON.stringify({ count: 0 }));
}

let form: Report = {
    entrypoint: {
        entrypoint: [],
        count: 0
    },
    bundles: {
        chunks: {},
        assets: {
            filecount: 0,
            filesize: 0,
            upperEchelon: {
                size: {}
            }
        },
        pkg: {
            name: "",
            path: "",
            filecount: 0,
            size: 0,
            att: 0,
            disposeSpeed: 0,
            fetchFailed: 0
        }
    },
    failedToInspect: {
        list: [],
        count: 0
    },
    bundle: {} as bundle
};

const initBundle = (key: string) => {

    return form.bundle[key] = {
        main: {} as Child,
        childs: [],
        analysis: {
            kinds: { JSF: 0, TSF: 0, NDM: 0, TSD: 0, VUE: 0, JSN: 0, VIN: 0, WEB: 0 },
            perfConcentration: 0,
            topImporters: [],
            aboveOfAverage: { percentage: 0, list: [] }
        }
    };

};


export class formAssign {

    public receiver(from: 'ast' | 'tsc' | 'other' | 'pkg' | 'content' | 'asset', entry: string, payloads: any) {

        switch (from) {
            case 'ast':

                console.log('we are in receiver!');

                const entryName = (entry.replace(/\\/g, '/')).split('/').pop()!;

                form.bundle[entryName] = (form.bundle[entryName] || initBundle(entryName));

                if (entryName === payloads.fileName) {
                    form.bundle[entryName].main = payloads;
                } else {
                    form.bundle[entryName].childs.push(payloads);
                }

                break;
            case 'tsc':

                console.log('here is tsc!');
                // payloads is expected to be an array of { file: string, duration: { duration: number, unit: string } }
                if (!Array.isArray(payloads)) return;

                try {
                    payloads.forEach(trace => {
                        const traceFile = (trace.file || '').replace(/\\/g, '/');
                        const traceFileName = traceFile.split('/').pop();

                        if (!traceFileName) return;

                        // Traverse bundles to find matching module
                        for (const entry in form.bundle) {
                            const bundle = form.bundle[entry];

                            // Check main
                            if (bundle.main.fileName === traceFileName) {
                                bundle.main.diagnostics.tsc.total.att = trace.duration.duration + trace.duration.unit;
                            }

                            // Check childs
                            const target = bundle.childs.find(c => c.fileName === traceFileName);
                            if (target) {
                                target.diagnostics.tsc.total.att = trace.duration.duration + trace.duration.unit;
                            }
                        }
                    });
                } catch (error) {
                    console.error('Error processing trace:', error);
                }

                break;
            case 'pkg':
                form.bundles.pkg.name = payloads.name;
                form.bundles.pkg.path = payloads.path;
                form.bundles.pkg.size = (form.bundles.pkg.size as number) + payloads.size;
                break;
            case 'other':
                if (payloads.fetchFailed) {
                    form.bundles.pkg.fetchFailed ? form.bundles.pkg.fetchFailed += payloads.fetchFailed : form.bundles.pkg.fetchFailed = payloads.fetchFailed;
                };

                if (payloads.failList) {
                    form.failedToInspect.list = payloads.failList;
                    form.failedToInspect.count = payloads.failList.length;
                }
                break;
            case 'content':
                // Plugin now sends raw numbers, we format them here for chunks if needed, 
                // BUT chunks definition in interface is strings. 
                // So we format it back to string for consistency with existing chunk interface
                form.bundles.chunks[payloads.name] = {
                    ...payloads,
                    size: payloads.size.toFixed(2) + 'KB',
                    att: payloads.att.toFixed(2) + 'ms',
                    disposeSpeed: payloads.disposeSpeed.toFixed(2) + 'KB/s'
                };

                console.log('payloads: ', payloads);

                console.log('received chunks');
                break;

            case 'asset':
                const asset = form.bundles.assets;

                // 1. Accumulate Values
                asset.filecount++;
                asset.filesize += payloads.size;

                // 2. Update Top 3 (Rolling Leaderboard)
                const updateTop3 = (category: 'size', key: string, value: number) => {
                    const params = {
                        size: 'KB'
                    };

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

                break;
        }

    }

    public bundledTime = 0;

    public reset() {
        form.entrypoint = { entrypoint: [], count: 0 };
        form.bundles = {
            chunks: {},
            assets: {
                filecount: 0,
                filesize: 0,
                upperEchelon: {
                    size: {}
                }
            },
            pkg: { name: "", path: "", filecount: 0, size: 0, att: 0, disposeSpeed: 0, fetchFailed: 0 }
        };
        form.failedToInspect = { list: [], count: 0 };
        form.bundle = {};
        this.bundledTime = 0;
    }

    /**
     * Writes a JSON report for a single entry and coordinates cross-process completion.
     * Emits successMsg to stdout when all entries across all processes have been written.
     */
    public async writeEntry(entryName: string, payloads: { root: string }) {

        // Run TSC trace analysis before writing
        try {
            console.log('[Flow Trace]: Starting TSC Trace analysis...');
            const traceResults = await parseTrace(payloads.root);
            if (traceResults && traceResults.length > 0) {
                this.receiver('tsc', '', traceResults);
                console.log('[Flow Trace]: Trace integrated successfully.');
            } else {
                console.log('[Flow Trace]: No trace data (acceptable).');
            }
        } catch (e) {
            console.log('[Flow Trace]: trace generate failed by: ', e);
        }

        // Set entrypoint metadata from the current in-memory form
        const entryData: Report = {
            ...form,
            entrypoint: {
                entrypoint: [entryName],
                count: 1
            }
        };

        // Sanitize entry name for safe filename
        const safeName = entryName.replace(/[^a-zA-Z0-9_\-.]/g, '_').replace(/_{2,}/g, '_');
        const dumpPath = join(process.cwd(), '.flow', 'entries',  `flow-report-${safeName}.json`);
        writeFileSync(dumpPath, JSON.stringify(entryData, null, 2));
        console.log(`[Flow Inspector]: Written entry report → ${dumpPath}`);

        // Coordinate completion across all processes via disk
        const written = diskIncrementWrittenCount();
        const expected = diskGetExpectedTotal();

        console.log(`[Flow Inspector]: Progress ${written}/${expected} entries written.`);

        if (written >= expected && expected > 0) {
            console.log(successMsg);
        }
    }

    /** Legacy write — kept for backward compat. Delegates to writeEntry. */
    public async write(expectedEntries: number, entrys: Set<string>, payloads: { root: string }) {

        console.log('[Flow Inspector (legacy write)]: delegating to writeEntry...');
        for (const entry of entrys) {
            const entryName = entry.replace(/\\/g, '/').split('/').pop() || 'unknown';
            await this.writeEntry(entryName, payloads);
        }
    }
}
