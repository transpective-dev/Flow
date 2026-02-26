import { Report } from "./interface.ts";
import { spawn } from "child_process";
import { join } from "path";
import { pathToFileURL } from "url";
import { successMsg } from "./assign.ts";
import { reseter } from "./plugin.ts";
import { ChildProcess } from "node:child_process";
import { child } from "./ast/analyzer.ts";

export const resolvedDirname = __dirname.replace(/\\/g, '/');


export let payloads: Report;

// start inspection
export const startIns = async (root: string, signal: AbortSignal): Promise<{ success: boolean | 'abort', code: number }> => {

    reseter(root);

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

    // Priority: build > watch (Wait for signal logic will handle exit timing)
    let launchCmd: string | null = null;

    if (scripts.build) {
        launchCmd = 'build';
    }

    // If no script found, fall back to direct vite build
    const useDirect = !launchCmd;

    if (useDirect) {
        console.log('[Flow Hub]: No npm script found, using direct vite build');
    }

    return new Promise(async (resolve, reject) => {

        try {

            // Priority chain (fastest → slowest):
            //   1. node + absolute vite.js path (bypasses npx overhead entirely)
            //   2. node + node_modules/.bin/vite (cross-platform bin shim)
            //   3. npx.cmd vite (slowest, cold-start ~60s, last resort)
            let spawnCmd = 'npx.cmd';
            let spawnArgs: string[] = ['vite', launchCmd || 'build'];
            let useShell = true;
            let nodeOpts = process.env.NODE_OPTIONS ? process.env.NODE_OPTIONS + ' ' : '';

            try {
                const { existsSync } = await import('node:fs');
                const { join, dirname } = await import('node:path');
                const { createRequire } = await import('node:module');

                // Fallback for CommonJS environments (like extension.cjs) where import.meta.url is undefined
                let _require: typeof require;
                if (typeof require !== 'undefined') {
                    _require = require;
                } else {
                    // @ts-ignore - TS complains about import.meta.url in CJS mode initially
                    _require = createRequire(import.meta.url);
                }

                // Resolve against the target workspace directory so it always finds the project's vite binary
                const vitePkgPath = _require.resolve('vite/package.json', { paths: [root] });
                const viteRoot = dirname(vitePkgPath);

                // Option 1: Direct bin/vite.js (fastest — no shim overhead)
                const directBin = join(viteRoot, 'bin', 'vite.js');

                // Option 2: node_modules/.bin/vite shim (cross-platform)
                const shimBin = join(viteRoot, '../../.bin', process.platform === 'win32' ? 'vite.cmd' : 'vite');

                if (existsSync(directBin)) {
                    spawnCmd = 'node'; // Use system Node
                    // Direct argument injection bypasses all CMD/Env parsing bugs with paths containing spaces
                    spawnArgs = ['--import', loaderUrl, directBin, launchCmd || 'build'];
                    useShell = false;
                    console.log('[Flow Hub]: ⚡ Option 1 — Direct node + vite.js');
                } else if (existsSync(shimBin)) {
                    spawnCmd = shimBin;
                    spawnArgs = [launchCmd || 'build'];
                    nodeOpts += `--import "${loaderUrl}"`;
                    useShell = true;
                    console.log('[Flow Hub]: 🔶 Option 2 — .bin/vite shim');
                } else {
                    nodeOpts += `--import "${loaderUrl}"`;
                    console.log('[Flow Hub]: ⚠️ Option 3 — npx fallback (slow)');
                }
            } catch (e) {
                nodeOpts += `--import "${loaderUrl}"`;
                console.log('[Flow Hub]: ⚠️ Binary resolution failed, using npx fallback:', e);
            }

            console.log(`[Flow Hub]: Launching with ${useDirect ? 'direct vite build' : `script: ${launchCmd}`}`);
            console.log(`[Flow Hub]: Loader: ${loaderUrl}`);
            console.log(`[Flow Hub]: Plugin: ${pluginUrl}`);

            const child = spawn(spawnCmd, spawnArgs, {
                cwd: root,
                env: {
                    ...process.env,
                    // Determine if we need to pass loader via NODE_OPTIONS (only if using shim/npx)
                    NODE_OPTIONS: nodeOpts.trim() || undefined,
                    // Tell proxy-loader where to find our plugin bundle
                    FLOW_PLUGIN_PATH: pluginUrl,
                    // Prevent VS Code electron from interfering
                    ELECTRON_RUN_AS_NODE: undefined,
                    ELECTRON_NO_ASAR: undefined,
                },
                shell: useShell,
                windowsHide: true,
                stdio: ['ignore', 'pipe', 'pipe']
            });

            if (child.stderr) {
                child.stderr.on('data', (d) => {
                    console.log('[Flow Hub] 🛑 Vite Error Dump: ' + d.toString());
                });
            }

            signal.addEventListener('abort', () => {
                if (!child.killed) {
                    if (process.platform === 'win32' && child.pid) {
                        spawn('taskkill', ['/pid', child.pid.toString(), '/f', '/t']);
                    } else {
                        child.kill();
                    }
                    console.log("[Flow Hub]: Inspection aborted by user.");
                    resolve({ success: 'abort', code: 0 });
                }
            }, { once: true });

            // Blocking mechanism: wait for report signal, process exit, or 5-minute timeout
            const waitForReport = new Promise<{ success: boolean, code: number }>((resolve) => {

                child.stdout?.on('data', (data) => {
                    const msg = data.toString();

                    // Forward all output to Debug Console for visibility
                    process.stdout.write(msg);

                    // Check for success signal
                    if (msg.includes(successMsg)) {
                        console.log('[Flow Hub]: Report generated successfully by data');
                        resolve({ success: true, code: 0 });
                    }
                });

                child.on('exit', (code) => {
                    console.log('[Flow Hub]: Process exited. code: ', code);
                    // Fallback resolve: if successMsg was already received, this is a no-op
                    resolve({ success: false, code: code! });
                });

                child.on('error', (error: Error, code: number) => {
                    console.error(`[Flow Hub]: Error: ${error}`);
                    child.kill();
                    resolve({ success: false, code: code });
                });
            });

            // This blocks the startIns execution safely within the async executor
            const res = await waitForReport;

            resolve(res);
        } catch (e) {
            console.log(e);
            reject(
                { success: false, code: 1 }
            );
        }
    });
};
