import type { Report } from "./interface.ts";
import type { Child } from "./interface.ts";
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

const form: Report = {
    entrypoint: {
        entrypoint: [],
        count: 0
    },
    bundles: {
        bundles: {},
        total: {
            fileSize: "0 KB",
            bundleTime: "0ms"
        },
        avgSpeed: "0 KB/s"
    },
    main: {} as Child,
    childs: {},
    analysis: {
        kinds: { JSF: 0, TSF: 0, NDM: 0, TSD: 0, VUE: 0, JSN: 0, VIN: 0, WEB: 0 },
        perfConcentration: 0,
        topImporters: [],
        aboveOfAverage: { percentage: 0, list: [] }
    }
};

export class formAssign {

    public receiver(key: string, from: 'ast' | 'tsc', entry: string,  payloads: any) {

        if (entry.includes(payloads.fileName)){
            form.main = payloads;
        } else {
            form.childs[payloads.fileName] = payloads;
        }
        
    }

    public show() {
        const dumpPath = join(process.cwd(), 'flow-debug-dump.json');
        writeFileSync(dumpPath, JSON.stringify(form, null, 2));
        console.log(`[Flow Inspector]: Data dumped to ${dumpPath}`);
    }
}

