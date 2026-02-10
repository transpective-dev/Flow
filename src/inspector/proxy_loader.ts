import { join, dirname } from "path";
import { pathToFileURL, fileURLToPath } from "url";
import plugin from "./plugin.ts";

// get root
export const targetRoot = process.env.FLOW_TARGET_ROOT;

// ESM __dirname & __filename shim
// We set these to the targetRoot so that the user's config (which might use __dirname)
// resolves paths relative to THEIR project, not OUR dist folder.
// Also shim for ESM bare words.
if (targetRoot) {
    const normalizedRoot = targetRoot.replace(/\\/g, '/');
    // @ts-ignore
    globalThis.__dirname = normalizedRoot;
    // @ts-ignore
    globalThis.__filename = join(normalizedRoot, 'vite.config.ts').replace(/\\/g, '/');
}

export async function loadUserConfig() {
    if (!targetRoot) {
        throw new Error("[Flow Proxy]: FLOW_TARGET_ROOT is missing.");
    }

    const userConfigPath = (() => {
        const i = join(targetRoot, 'vite.config.ts');
        return i.replace(/\\/g, '/');
    })();

    const configUrl = pathToFileURL(userConfigPath).href;

    try {
        let getConfig = await import(configUrl);

        let userConfig = getConfig.default || getConfig;

        // dispose case of default is function
        const config = typeof userConfig === 'function' ? await userConfig({}) : userConfig;

        if (!config.plugins) {
            config.plugins = [];
        }

        config.plugins?.push(plugin.frontendPlugin());
        config.plugins?.push(plugin.backendVitePlugin());

        return config;

    } catch (err) {
        console.error(`[Flow Proxy]: cant load user config: ${userConfigPath}`, err);
        return {};
    }
}

export default async () => await loadUserConfig();

