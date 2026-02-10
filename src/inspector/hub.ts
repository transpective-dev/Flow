import { Report } from "./interface.ts";
import { spawn } from "child_process";
import { join } from "path";
import { pathToFileURL } from "url";



export const resolvedDirname = __dirname.replace(/\\/g, '/');


export let payloads: Report;

// start inspection
export const startIns = async (root: string): Promise<{ success: boolean, code: number }> => {
    const normalizedRoot = root.replace(/\\/g, '/');

    console.log(resolvedDirname);

    // ── Loader-based injection (ported from flow-beta) ──
    // Instead of passing --config (which leaks to electron-builder),
    // we use NODE_OPTIONS=--import to inject a loader hook that
    // modifies Vite's source code IN MEMORY.
    const loaderPath = join(resolvedDirname, 'proxy-loader.mjs').replace(/\\/g, '/');
    const pluginPath = join(resolvedDirname, 'vite-plugin.mjs').replace(/\\/g, '/');

    // Convert to file:// URLs for ESM compatibility
    const loaderUrl = pathToFileURL(loaderPath).href;
    const pluginUrl = pathToFileURL(pluginPath).href;

    // Read package.json to find the best build script
    const { readFile } = await import('node:fs/promises');
    const packageJson = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
    const scripts = packageJson.scripts || {};

    // For persistent inspection and report stability, only use 'watch' script.
    // This prevents the process from exiting before async reports are complete.
    let launchCmd: string | null = null;
    if (scripts.watch) {
        launchCmd = 'watch';
    }

    // If no script found, fall back to direct vite build
    const useDirect = !launchCmd;

    if (useDirect) {
        console.log('[Flow Hub]: No npm script found, using direct vite build');
    }

    return new Promise((resolve, reject) => {

        const spawnCmd = useDirect ? 'npx.cmd' : 'npm.cmd';
        const spawnArgs = useDirect
            ? ['vite', 'build']
            : ['run', launchCmd!];

        console.log(`[Flow Hub]: Launching with ${useDirect ? 'direct vite build' : `script: ${launchCmd}`}`);
        console.log(`[Flow Hub]: Loader: ${loaderUrl}`);
        console.log(`[Flow Hub]: Plugin: ${pluginUrl}`);

        const child = spawn(spawnCmd, spawnArgs, {
            cwd: root,
            env: {
                ...process.env,
                // KEY: Inject loader via NODE_OPTIONS
                // --import runs our proxy-loader.mjs before ANY user code
                // This works for both CJS and ESM projects
                NODE_OPTIONS: `--import "${loaderUrl}"`,
                // Tell proxy-loader where to find our plugin bundle
                FLOW_PLUGIN_PATH: pluginUrl,
                // Prevent VS Code electron from interfering
                ELECTRON_RUN_AS_NODE: undefined,
                ELECTRON_NO_ASAR: undefined,
            },
            shell: true,
            windowsHide: true,
            stdio: ['inherit', 'pipe', 'pipe']
        });



        let stdoutBuffer = '';
        let stderrBuffer = '';

        const filterAndLog = (raw: string, isError: boolean) => {
            const forbidden = /mcp/i;
            if (!forbidden.test(raw)) {
                if (isError) {
                    process.stderr.write(raw + '\n');
                } else {
                    process.stdout.write(raw + '\n');
                }
            }
        };

        const handleData = (data: Buffer, bufferKey: 'stdout' | 'stderr') => {
            let currentBuffer = bufferKey === 'stdout' ? stdoutBuffer : stderrBuffer;
            currentBuffer += data.toString();

            const lines = currentBuffer.split(/\r?\n/);
            const lastLine = lines.pop() || '';
            if (bufferKey === 'stdout') stdoutBuffer = lastLine;
            else stderrBuffer = lastLine;

            for (const line of lines) {
                filterAndLog(line, bufferKey === 'stderr');
            }
        };

        child.stdout?.on('data', (data) => handleData(data, 'stdout'));
        child.stderr?.on('data', (data) => handleData(data, 'stderr'));

        child.on('exit', (code) => {
            if (stdoutBuffer) filterAndLog(stdoutBuffer, false);
            if (stderrBuffer) filterAndLog(stderrBuffer, true);
            if (code === 0) {
                resolve({ success: true, code: 0 });
            } else {
                resolve({ success: false, code: code as number });
            }
        });

        child.on('error', (error) => {
            console.error(`[Flow Hub]: Error: ${error}`);
            child.kill();
            resolve({ success: false, code: 1 });
        });
    });

};
