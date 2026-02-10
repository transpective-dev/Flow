import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
import { fileURLToPath, URL } from 'node:url';
import flowInspectorModule from './src/inspector/plugin.ts';

const flowInspector = (flowInspectorModule as any).default ?? flowInspectorModule;

// https://vitejs.dev/config/
export default defineConfig({
    plugins: [
        vue(),
        flowInspector.frontendPlugin()
    ],
    build: {
        outDir: 'dist/webviews',
        lib: {
            entry: fileURLToPath(new URL('./src/webviews/main.ts', import.meta.url)),
            name: 'FlowWebview',
            fileName: 'main',
            formats: ['es'],
        },
        rollupOptions: {
        },
    },
    resolve: {
        alias: {
            '@': fileURLToPath(new URL('./src', import.meta.url))
        }
    },
    define: {
        'process.env.NODE_ENV': JSON.stringify(process.env.NODE_ENV || 'development'),
    },
});
