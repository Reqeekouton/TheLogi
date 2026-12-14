import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';
import vue from '@vitejs/plugin-vue';

const webDir = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(webDir, '..');

function manifestVersion() {
  try {
    const xml = fs.readFileSync(path.join(rootDir, 'android', 'AndroidManifest.xml'), 'utf8');
    const code = /android:versionCode="(\d+)"/.exec(xml);
    const name = /android:versionName="([^"]+)"/.exec(xml);
    return { code: code ? Number(code[1]) : 0, name: name ? name[1] : '0.0.0' };
  } catch (e) {
    return { code: 0, name: '0.0.0' };
  }
}

export default defineConfig(() => {
  const ver = manifestVersion();
  return {
    root: rootDir,
    plugins: [vue()],
    define: {
      __APP_VERSION__: JSON.stringify(ver.name),
      __VERSION_CODE__: JSON.stringify(ver.code),
    },
    test: {
      environment: 'jsdom',
      include: ['test/ui/**/*.spec.js'],
      css: false,
      restoreMocks: true,
    },
  };
});
