import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';
import vue from '@vitejs/plugin-vue';

const webDir = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(webDir, '..');

function appVersion() {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
    return { code: Number(pkg.versionCode) || 0, name: String(pkg.version || '0.0.0') };
  } catch (e) {
    return { code: 0, name: '0.0.0' };
  }
}

export default defineConfig(() => {
  const ver = appVersion();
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
