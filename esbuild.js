import * as esbuild from "esbuild";
import path from "node:path";

const production = process.argv.includes("--production");
const watch = process.argv.includes("--watch");

/**
 * @type {import('esbuild').Plugin}
 */
const esbuildProblemMatcherPlugin = {
  name: "esbuild-problem-matcher",

  setup(build) {
    build.onStart(() => {
      console.log("[watch] build started");
    });
    build.onEnd((result) => {
      result.errors.forEach(({ text, location }) => {
        console.error(`✘ [ERROR] ${text}`);
        console.error(
          `    ${location.file}:${location.line}:${location.column}:`,
        );
      });
      console.log("[watch] build finished");
    });
  },
};

async function main() {
  // ── Extension (CJS) ──
  const ctx = await esbuild.context({
    entryPoints: ["src/extension.ts"],
    bundle: true,
    format: "cjs",
    minify: production,
    sourcemap: !production,
    sourcesContent: false,
    platform: "node",
    outfile: "dist/extension.cjs",
    external: ["vscode"],
    logLevel: "silent",
    plugins: [esbuildProblemMatcherPlugin],
  });

  // ── Proxy Loader (ESM) ──
  // Loaded via NODE_OPTIONS=--import, must be ESM (.mjs)
  // Uses import.meta.url, register(), and load() hooks
  const proxyLoaderESM = await esbuild.context({
    entryPoints: ["src/inspector/proxy-loader.mts"],
    bundle: true,
    format: "esm",
    minify: production,
    sourcemap: !production,
    sourcesContent: false,
    platform: "node",
    outfile: "dist/proxy-loader.mjs",
    external: ["vscode"],
    logLevel: "silent",
    plugins: [esbuildProblemMatcherPlugin],
  });

  // Custom plugin to redirect 'tty' and 'util' to our polyfills
  const nodePolyfillsPlugin = {
    name: "node-polyfills",
    setup(build) {
      build.onResolve({ filter: /^tty$/ }, () => {
        return { path: path.resolve("src/inspector/tty-polyfill.js") };
      });
      build.onResolve({ filter: /^util$/ }, () => {
        return { path: path.resolve("src/inspector/util-proxy.js") };
      });
    },
  };

  // ── Vite Plugin Entry (ESM) ──
  const vitePlugin = await esbuild.context({
    entryPoints: ["src/inspector/vite-plugin.mts"],
    bundle: true,
    format: "esm",
    minify: production,
    sourcemap: !production,
    sourcesContent: false,
    platform: "node",
    outfile: "dist/vite-plugin.mjs",
    external: ["vscode", "vite"],
    logLevel: "silent",
    plugins: [esbuildProblemMatcherPlugin, nodePolyfillsPlugin],
  });

  // ── Plugin Backend/Frontend Logic (ESM) ──
  const pluginESM = await esbuild.context({
    entryPoints: ["src/inspector/plugin.ts"],
    bundle: true,
    format: "esm",
    minify: production,
    sourcemap: !production,
    sourcesContent: false,
    platform: "node",
    outfile: "dist/plugin.mjs",
    external: ["vscode", "vite"],
    logLevel: "silent",
    plugins: [esbuildProblemMatcherPlugin, nodePolyfillsPlugin],
  });

  // ── Worker Thread Logic (ESM) ──
  const astWorker = await esbuild.context({
    entryPoints: ["src/inspector/ast/ast_generate.ts"],
    bundle: true,
    format: "esm",
    minify: production,
    sourcemap: !production,
    sourcesContent: false,
    platform: "node",
    outfile: "dist/ast_generate.mjs",
    external: ["vscode", "typescript"],
    logLevel: "silent",
    plugins: [esbuildProblemMatcherPlugin, nodePolyfillsPlugin],
  });

  // ── Legacy: injector (deprecated, kept for build compatibility) ──
  const injector = await esbuild.context({
    entryPoints: ["src/inspector/injector.ts"],
    bundle: true,
    format: "cjs",
    minify: production,
    sourcemap: !production,
    sourcesContent: false,
    platform: "node",
    outfile: "dist/injector.cjs",
    external: ["vscode", "esbuild"],
    logLevel: "silent",
    plugins: [esbuildProblemMatcherPlugin],
  });

  // ── Legacy: proxy_loader CJS (deprecated, kept for fallback) ──
  const proxyLoaderCJS = await esbuild.context({
    entryPoints: ["src/inspector/proxy_loader.ts"],
    bundle: true,
    format: "cjs",
    minify: production,
    sourcemap: !production,
    sourcesContent: false,
    platform: "node",
    outfile: "dist/proxy_loader.cjs",
    external: ["vscode"],
    logLevel: "silent",
    plugins: [esbuildProblemMatcherPlugin],
  });

  if (watch) {
    await ctx.watch();
    await proxyLoaderESM.watch();
    await vitePlugin.watch();
    await pluginESM.watch();
    await astWorker.watch();
    await injector.watch();
    await proxyLoaderCJS.watch();
  } else {
    await ctx.rebuild();
    await proxyLoaderESM.rebuild();
    await vitePlugin.rebuild();
    await pluginESM.rebuild();
    await astWorker.rebuild();
    await injector.rebuild();
    await proxyLoaderCJS.rebuild();
    await ctx.dispose();
    await proxyLoaderESM.dispose();
    await vitePlugin.dispose();
    await pluginESM.dispose();
    await astWorker.dispose();
    await injector.dispose();
    await proxyLoaderCJS.dispose();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
