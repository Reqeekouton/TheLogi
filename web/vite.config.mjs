import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
import { viteSingleFile } from 'vite-plugin-singlefile';

const webDir = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(webDir, '..');

function manifestVersion() {
  try {
    const xml = fs.readFileSync(path.join(rootDir, 'android', 'AndroidManifest.xml'), 'utf8');
    const code = /android:versionCode="(\d+)"/.exec(xml);
    const name = /android:versionName="([^"]+)"/.exec(xml);
    return {
      code: code ? Number(code[1]) : 0,
      name: name ? name[1] : '0.0.0',
    };
  } catch (e) {
    return { code: 0, name: '0.0.0' };
  }
}

export default defineConfig(({ mode }) => {
  const single = mode === 'single';
  const ver = manifestVersion();
  const outDir = single ? path.join(rootDir, 'dist') : path.join(rootDir, 'dist', 'web');

  const plugins = [vue()];
  if (single) {
    plugins.push(viteSingleFile());
    plugins.push({
      name: 'rename-single-output',
      closeBundle() {
        const from = path.join(rootDir, 'dist', 'index.html');
        const to = path.join(rootDir, 'dist', 'chaincheck.html');
        if (fs.existsSync(from)) fs.renameSync(from, to);
      },
    });
  }

  return {
    root: webDir,
    base: './',
    define: {
      __APP_VERSION__: JSON.stringify(ver.name),
      __VERSION_CODE__: JSON.stringify(ver.code),
    },
    plugins,
    build: {
      target: 'chrome84',
      outDir,
      emptyOutDir: !single,
      cssCodeSplit: false,
    },
    server: {
      fs: { allow: [rootDir] },
    },
  };
});
