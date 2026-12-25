import { fileURLToPath } from 'node:url';
import vue from '@vitejs/plugin-vue';
import { createServer } from 'vite';
import { createSSRApp, ssrContextKey } from 'vue';

export async function startLoader() {
    const server = await createServer({
        root: fileURLToPath(new URL('../..', import.meta.url)),
        configFile: false,
        // 起動中の開発用Viteと、キャッシュを取り合わないようにする
        cacheDir: '/tmp/vite-js-test',
        logLevel: 'error',
        appType: 'custom',
        optimizeDeps: { noDiscovery: true },
        server: { middlewareMode: true, hmr: false, ws: false, watch: null },
        plugins: [vue()],
    });

    return { load: (path) => server.ssrLoadModule(path), close: () => server.close() };
}

// Nodeには画面がないため、描画はせずにsetupだけを動かす
export function runSetup(component, props) {
    const app = createSSRApp({}).provide(ssrContextKey, {});

    return app.runWithContext(() => component.setup(props, { expose() {} }));
}
