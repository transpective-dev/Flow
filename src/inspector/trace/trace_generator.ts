import { spawn } from 'node:child_process'; // create child process
import { tmpdir } from 'node:os'; // find temp directory
import { join } from 'node:path'; // join path
import { mkdtemp, rm } from 'node:fs/promises'; // make temp directory and remove temp directory

export class generator {

    private tempPath: string | null = null;

    private async sandbox() {
        const baseDir = join(tmpdir(), 'flow-trace'); // find temp directory
        this.tempPath = await mkdtemp(baseDir); // create sandbox folder
        return this.tempPath;
    }

    // projectPath is the path of file we want to analyze
    public async runProve(projectPath: string): Promise<string> {

        const sandbox = await this.sandbox(); // create sandbox

        console.log('were in sandbox !: ', sandbox);

        return new Promise((resolve, reject) => {

            try {


                const child = spawn('npx.cmd', [
                    'tsc',
                    '--noEmit',
                    '--generateTrace', sandbox
                ], {
                    cwd: projectPath,
                    shell: true,
                    stdio: 'pipe' // Change to pipe to capture output
                });

                console.log('[Flow Trace Gen]: Child process spawned, PID:', child.pid);

                child.stdout?.on('data', (data) => console.log('[Flow Trace Gen] stdout:', data.toString()));
                child.stderr?.on('data', (data) => console.log('[Flow Trace Gen] stderr:', data.toString()));

                // start listening
                child.on('close', (code) => {

                    // allow error code 2 because tsc will generate trace even there is error
                    if (code === 0 || code === 2) {
                        console.log('trace done');
                        resolve(sandbox); // return sandbox path
                    } else {
                        reject(new Error(`[Flow Trace]: TSC abnormal exit with code: ${code}`));
                    }

                });

                child.on('error', (err) => {
                    reject(new Error(`[Flow Trace]: Failed to start trace process: ${err.message}`));
                });
            } catch (err) {
                reject(new Error(`[Flow Trace]: Failed to start trace process: ${err}`));
            }
        });

    }


    // delete trace file
    public async cleanup() {

        // delete if exist
        if (this.tempPath) {
            try {
                console.log(`[Flow Trace]: Task finished, cleaning up sandbox: ${this.tempPath}`);
                await rm(this.tempPath, { recursive: true, force: true });
                this.tempPath = null;
            } catch (err) {
                console.warn(`[Flow Trace]: Failed to clean up sandbox (but it doesn't affect the result): ${err}`);
            }
        }

    }

}
