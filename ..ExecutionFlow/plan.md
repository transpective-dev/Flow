[INTENT]: {

    PROBLEM:: 'Flow' uses a complex and unstable 'injector.ts' + 'esm_loader.mjs' setup to patch esbuild for backend inspection. 'Playground' uses a simpler, stable approach.
    EXPECT: Simplify 'Flow' by adopting the 'Playground' approach: use 'backendVitePlugin' directly in 'proxy_loader.ts', allowing us to delete the complex injection logic.

}

[PLAN]: {

    phase1. Modify 'proxy_loader.ts' to inject 'backendVitePlugin'.
    |
    phase2. Verify the fix by running the 'Flow' project (inspector).
    |
    phase3. Delete obsolete files ('injector.ts', 'esm_loader.mjs', 'injector.cjs', etc.).
    |
    phase4. Update 'hub.ts' to remove 'NODE_OPTIONS' injection.

}

[DETAIL]: {

    [PHASE1]: {
        DONE: Edit 'src/inspector/proxy_loader.ts'.
        USE: replace_file_content
        EXPECT: 'config.plugins' includes 'plugin.backendVitePlugin()'.
    }
    [PHASE3]: {
        TODO: Remove 'src/inspector/injector.ts', 'src/inspector/esm_loader.mjs'.
        USE: run_command (rm)
        EXPECT: Cleanup of 3+ files.
    }
    [PHASE4]: {
        TODO: Edit 'src/inspector/hub.ts' to remove 'NODE_OPTIONS'.
        USE: replace_file_content
        EXPECT: Spawn command assumes normal 'npm run' without loader injection.
    }

}
