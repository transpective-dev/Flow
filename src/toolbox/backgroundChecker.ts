// Universal backend build detection for Vite projects
// Covers: Electron (main/preload), SSR, Library mode, Node-targeted builds
// Prioritizes official Vite signals (ssr/lib), then target, then external Node modules
export function isBackendBuild(cfg: any): boolean {
    if (!cfg) return false;

    // Dev mode is never backend
    if (cfg.command === 'serve') return false;

    // Explicit Vite backend indicators
    if (cfg.build?.ssr) return true;                    // SSR (Node environment)
    if (cfg.build?.lib) return true;                    // Library mode (typically Node/universal)

    // Target explicitly includes Node
    const target = cfg.build?.target;
    if (target) {
        const targets = Array.isArray(target) ? target : [target];
        if (targets.some((t: string) => 
            String(t).toLowerCase().includes('node')
        )) {
            return true;
        }
    }

    // Strongest signal: external includes Node built-ins (common in backend/main/preload)
    const external = cfg.build?.rollupOptions?.external;
    if (external) {
        const externals = typeof external === 'function' 
            ? []  // Can't statically analyze function form
            : Array.isArray(external) ? external : [external];

        const nodeBuiltins = ['fs', 'path', 'crypto', 'os', 'electron', 'child_process', 'net', 'http'];
        if (externals.some((ext: any) => 
            typeof ext === 'string' && nodeBuiltins.some(builtin => ext.includes(builtin))
        )) {
            return true;
        }
    }

    // Backward-compatible fallback for Electron-specific targets
    if (target) {
        const targets = Array.isArray(target) ? target : [target];
        if (targets.some((t: string) => 
            String(t).toLowerCase().includes('electron-main') || 
            String(t).toLowerCase().includes('electron-preload')
        )) {
            return true;
        }
    }

    return false;
}

// Renderer (frontend) is mutually exclusive with backend
export function isRendererBuild(cfg: any): boolean {
    if (!cfg) return false;
    if (cfg.command === 'serve') return true;  // Dev mode is always renderer
    return !isBackendBuild(cfg);
}