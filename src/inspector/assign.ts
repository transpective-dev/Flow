import type { Report, bundle, Child } from "./interface.ts";
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readdirSync, statSync } from "node:fs";
import toolbox from '../toolbox/converter.ts';
import { parseTrace } from "./trace_parser.mts";

// Using a fixed string for cross-process signal detection
export const successMsg = "[Flow Inspector]: Report generated successfully.";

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

    public async write(expectedEntries: number, entrys: Set<string>, payloads: { root: string }) {

        console.log('were in write!');
        console.log(expectedEntries);
        console.log(this.bundledTime);

        form.entrypoint.count = expectedEntries;
        form.entrypoint.entrypoint = Array.from(entrys);

        // Pending: wait until all entries have completed generateBundle
        if (this.bundledTime <= expectedEntries) {
            console.log('were in write if!');
            try {
                await new Promise<void>((resolve) => {
                    console.log('still in out', expectedEntries, this.bundledTime);
                    const pending = setInterval(() => {
                        if (this.bundledTime >= expectedEntries) {

                            form.bundles.pkg.filecount = Object.keys(form.bundles.chunks).length + form.bundles.assets.filecount;

                            // Calculate total ATT from chunks
                            const totalAtt = Object.values(form.bundles.chunks).reduce((sum, i) => sum + parseFloat(i.att), 0);
                            form.bundles.pkg.att = totalAtt.toFixed(2) + 'ms';

                            // Calculate Size (already accumulated as number in pkg.size)
                            const totalSize = form.bundles.pkg.size as number;
                            form.bundles.pkg.size = totalSize.toFixed(2) + 'KB';

                            // Calculate Dispose Speed
                            // Speed = Size (KB) / Time (s)
                            const timeInSeconds = toolbox.calcMultiplier(totalAtt);
                            const speed = timeInSeconds > 0 ? totalSize / timeInSeconds : 0;

                            form.bundles.pkg.disposeSpeed = speed.toFixed(2) + 'KB/s';

                            // Format assets total before writing
                            const assets = form.bundles.assets;
                            assets.filesize = (assets.filesize as number).toFixed(2) + 'KB';

                            clearInterval(pending);

                            console.log('done!');
                            resolve();
                        }
                    }, 10000);
                    pending;
                });
            } catch (error) {
                console.log(error);
            }
        }

        console.log('bundletime: ', this.bundledTime);

        try {
            console.log('[Flow Trace]: Starting TSC Trace analysis...');
            const traceResults = await parseTrace(payloads.root); // Guaranteed blocking via await
            if (traceResults && traceResults.length > 0) {
                console.log('[Flow Trace]: Trace data received, integrating into report.: ', traceResults);
                this.receiver('tsc', '', traceResults);
                console.log('[Flow Trace]: Trace integrated successfully.');
            } else {
                console.log('[Flow Trace]: No trace data returned (this is acceptable).');
            }
        } catch (e) {
            console.log('trace generate failed by: ', e);
        }

        const dumpPath = join(process.cwd(), 'flow-debug-dump.json');
        writeFileSync(dumpPath, JSON.stringify(form, null, 2));

        console.log(successMsg);
    }
}
