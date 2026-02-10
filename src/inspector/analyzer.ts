import { Worker } from "worker_threads";
import { Child } from "./interface.ts";
import { ast_paylaods } from "./interface.ts";
import { join, dirname } from "path";
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

export let child: Child;

const pool_size = 4; // select pool size 
const workers: Worker[] = [];
const taskQueue: Array<{ code: string, resolve: Function, reject: Function }> = [];

// save instantiation to busyWorkers
const busyWorkers = new Set<Worker>();

function initPool() {
    // return when out of space
    if (workers.length > 0) return;

    // iterate based on pool_size count
    for (let i = 0; i < pool_size; i++) {



        // resolve worker path relative to this file (both in dist/)
        const workerPath = join(__dirname, 'ast_generate.mjs');
        const worker = new Worker(workerPath);

        workers.push(worker);

        // listen the message
        worker.on('message', (message) => {

            // to find relevant task
            const currentTask = (worker as any).currentTask;

            if (message.success) {
                currentTask.resolve(message.data);
            } else {
                currentTask.reject(new Error(message.error));
            }

            busyWorkers.delete(worker);

            dispatch();
        });

        worker.on('error', (error) => {
            console.log('<by error>: ', error);
            initPool();
        });

        worker.on('exit', (code) => {
            console.log('<by code> exit-code: ', code);
            initPool();
        });
    }
}

function dispatch() {

    if (taskQueue.length === 0) return; // return when out of task

    const idleWorker = workers.find(w => !busyWorkers.has(w));

    if (!idleWorker) return;

    const task = taskQueue.shift()!;

    busyWorkers.add(idleWorker);

    (idleWorker as any).currentTask = task;

    idleWorker.postMessage({ code: task.code, payloads: (task as any).payloads });
}

import { AST } from "./interface.ts";

export function analyzeCode(code: string, payloads: ast_paylaods): Promise<AST> {

    console.log('were in analyzer');

    initPool();

    return new Promise((resolve, reject) => {

        taskQueue.push({ code, resolve, reject, payloads } as any);
        dispatch();

    });
}