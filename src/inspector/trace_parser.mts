import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { generator } from "./trace_generator.ts";
import toolbox from "../toolbox/converter.ts";

interface Trace {
    name: string;
    cat: string;
    ph: string;
    ts: number;
    dur?: number;
    args?: {
        path?: string;
        fileName?: string;
        [key: string]: any;
    };
}

const gen = new generator();

export const parseTrace = async (root: string) => {

    if (!root) {
        throw new Error("[Flow Trace]: Root path is required");
    }

    console.log('[Flow Trace]: Entering parseTrace...');
    // Dependencies removed: stream-chain, stream-json (Native JSON.parse is used instead)

    try {
        console.log('[Flow Trace]: Generating trace...');
        const traceFolder = await gen.runProve(root); // get sandbox path
        console.log('[Flow Trace]: Trace folder created:', traceFolder);
        const traceFilePath = join(traceFolder, 'trace.json');

        console.log('[Flow Trace]: Reading trace file...');
        const content = await readFile(traceFilePath, 'utf8');
        // Clean ASCII control characters to prevent JSON parse errors
        const cleanContent = content.replace(/[\x00-\x1F\x7F]/g, '');

        console.log('[Flow Trace]: Parsing JSON...');
        const events: Trace[] = JSON.parse(cleanContent);

        const results: any[] = [];
        const stack: Trace[] = [];

        console.log(`[Flow Trace]: Processing ${events.length} events...`);

        for (const event of events) {
            // Only capture checkSourceFile events
            if (event.name !== 'checkSourceFile') continue;

            if (event.ph === 'B') {
                stack.push(event);
            } else if (event.ph === 'E') {
                const startEvent = stack.pop();
                if (startEvent) {
                    const durationMs = (event.ts - startEvent.ts) / 1000;
                    results.push({
                        file: event.args?.path || event.args?.fileName || startEvent.args?.path,
                        duration: {
                            duration: parseFloat(durationMs.toFixed(2)),
                            unit: 'ms'
                        }
                    });
                }
            } else if (event.ph === 'X') {
                // Fallback for complete events
                const durationMs = (event.dur || 0) / 1000;
                results.push({
                    file: event.args?.path || event.args?.fileName,
                    duration: {
                        duration: parseFloat(durationMs.toFixed(2)),
                        unit: 'ms'
                    }
                });
            }
        }

        console.log(`[Flow Trace]: Found ${results.length} checkSourceFile events.`);

        const sorted = results
            .sort((a, b) => b.duration.duration - a.duration.duration);

        await gen.cleanup();
        return sorted;

    } catch (e) {
        console.error('[Flow Trace Error]: Execution failed', e);
        await gen.cleanup();
        throw e;
    }
};
