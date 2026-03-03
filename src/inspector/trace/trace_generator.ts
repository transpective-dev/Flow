import { spawn } from 'node:child_process'; // create child process
import { join } from 'node:path'; // join path
import { mkdir, rm } from 'node:fs/promises'; // make temp directory and remove temp directory
import { arr } from '../../inspector/interface.ts';

export class generator {

    private tempPath: string | null = null;

    // projectPath is the path of file we want to analyze
    public async runProve(projectPath: string, regPath: arr): Promise<string> {

        // const saves = 

        const baseDir = join(projectPath, '.flow', 'trace');
        await mkdir(baseDir, { recursive: true });
        this.tempPath = baseDir; // create sandbox folder

        const sandbox = this.tempPath; // create sandbox

        console.log('were in sandbox !: ', sandbox);

        return new Promise((resolve, reject) => {

            try {

                const child = spawn('npx.cmd', [
                    'tsc',
                    '--noEmit',
                    `--generateTrace "${sandbox}"`,
                    '--traceResolution'
                ], {
                    cwd: projectPath,
                    shell: true,
                    stdio: 'pipe'
                });

                console.log('[Flow Trace Gen]: Child process spawned, PID:', child.pid);
                console.log('[Flow Trace Gen]: sandbox path →', sandbox);

                child.stdout?.on('data', (data) => {

                    const str = data.toString();
                    console.log('[Flow Trace Gen] stdout:', str);

                    if (str.includes('from')) {
                        if (str.includes('successfully resolved')) {

                        }
                    }
                });
                child.stderr?.on('data', (data) => console.log('[Flow Trace Gen] stderr:', data.toString()));

                child.on('close', (code) => {
                    // allow exit code 2: tsc still generates trace even with type errors
                    if (code === 0 || code === 2) {
                        console.log('[Flow Trace Gen]: trace done, exit code:', code);
                        resolve(sandbox);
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


    // Clears generated trace files inside the sandbox dir.
    // Does NOT delete the directory itself (avoids recreate overhead on next run).
    public async cleanup() {

        if (this.tempPath) {
            try {
                const { readdir } = await import('node:fs/promises');
                const files = await readdir(this.tempPath);
                await Promise.all(
                    files.map(f => rm(join(this.tempPath!, f), { recursive: true, force: true }))
                );
                console.log(`[Flow Trace]: Cleaned ${files.length} file(s) from sandbox: ${this.tempPath}`);
                this.tempPath = null;
            } catch (err) {
                console.warn(`[Flow Trace]: Failed to clean sandbox (non-fatal): ${err}`);
                this.tempPath = null;
            }
        }

    }

}
