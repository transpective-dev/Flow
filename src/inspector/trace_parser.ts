import { createReadStream } from 'node:fs';
import { join } from 'node:path';
import Chain from 'stream-chain';
import { parser } from 'stream-json/Parser';
import { streamArray } from 'stream-json/streamers/StreamArray';
import { generator } from "./trace_generator.ts";
import toolbox from "../toolbox.ts";

interface Trace {
    name: string;
    cat: string;
    ph: string;
    ts: number;
    dur?: number;
    args?: {
        path?: string;
        [key: string]: any;
    };
}

const gen = new generator();

export const parseTrace = async (root: string) => {

    if (!root) {
        throw new Error("[Flow Trace]: Root path is required");
    }

    const traceFolder = await gen.runProve(root); // get sandbox path
    const traceFilePath = join(traceFolder, 'trace.json'); // point to trace.json

    const results: any[] = [];

    return new Promise((resolve, reject) => {

        if (traceFolder) {
            const pipeline = new Chain([ // chaining stream

                createReadStream(traceFilePath), // create stream
                parser(), // parsing json
                streamArray(), // separate array to each object

                (data: any) => {
                    const event = data.value; // get event 

                    // only get complete-checkSourceFile event
                    if (event.name === 'checkSourceFile' && event.ph === 'X') {
                        return {
                            file: event.args?.path, // get target path
                            duration: toolbox.msFormat(event.dur) // get duration (ms)
                        };
                    }
                    return null; // discard other events
                },
            ]);

            pipeline.on('data', (data) => results.push(data));
            pipeline.on('end', () => {
                // 对结果按耗时排个序
                resolve(results.sort((a, b) => b.duration.duration - a.duration.duration).slice(0, 5));
                gen.cleanup();
            });
            pipeline.on('error', (err) => {
                reject(err);
                gen.cleanup();
            });

        }

    });

}