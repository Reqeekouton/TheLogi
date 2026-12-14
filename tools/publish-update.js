#!/usr/bin/env node
/*
 * 生成更新清单：把 APK 和 latest.json 放进 dist/update/，供上传到 Cloudflare Pages / R2。
 *
 * 用法（在项目根目录下）：
 *   node tools/publish-update.js --base https://你的域名
 *   node tools/publish-update.js --base https://你的域名 --notes docs/RELEASE-1.0.1-alpha.md
 *   node tools/publish-update.js -v 1.0.1-alpha -a release/chaincheck-1.0.1-alpha.apk --base https://x.pages.dev
 *
 * 产物：
 *   dist/update/latest.json
 *   dist/update/chaincheck-<版本>.apk
 *
 * 说明：这里只生成文件，不上传。上传到 Cloudflare 的步骤见 docs/UPDATES.md。
 */
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.join(__dirname, '..');

function parseArgs(argv) {
  const out = {
    version: '', apk: '', base: '', notes: '', notesFile: '',
    minVersionCode: 0, outDir: path.join(ROOT, 'dist', 'update'),
  };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '-v' || a === '--version') { out.version = argv[++i] || ''; continue; }
    if (a === '-a' || a === '--apk') { out.apk = argv[++i] || ''; continue; }
    if (a === '-b' || a === '--base') { out.base = argv[++i] || ''; continue; }
    if (a === '-n' || a === '--notes') { out.notes = argv[++i] || ''; continue; }
    if (a === '--notes-file') { out.notesFile = argv[++i] || ''; continue; }
    if (a === '--min-version-code') { out.minVersionCode = Number(argv[++i] || 0); continue; }
    if (a === '-o' || a === '--out') { out.outDir = path.resolve(ROOT, argv[++i] || ''); continue; }
    if (a === '-h' || a === '--help') { out.help = true; continue; }
    throw new Error('不认识的参数：' + a);
  }
  return out;
}

function pkgVersion() {
  try {
    return JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version || '';
  } catch (e) {
    return '';
  }
}

function manifestVersionCode() {
  try {
    const xml = fs.readFileSync(path.join(ROOT, 'android', 'AndroidManifest.xml'), 'utf8');
    const m = /android:versionCode="(\d+)"/.exec(xml);
    return m ? Number(m[1]) : 0;
  } catch (e) {
    return 0;
  }
}

function humanSize(n) {
  return n < 1024 * 1024 ? (n / 1024).toFixed(1) + ' KB' : (n / 1024 / 1024).toFixed(1) + ' MB';
}

(function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log(fs.readFileSync(__filename, 'utf8').split('*/')[0].replace(/^[\s\S]*?\/\*\s*/, '').trim());
    return;
  }

  const version = args.version || pkgVersion();
  if (!version) throw new Error('读不到版本号：用 -v 指定，或检查 package.json');
  if (!args.base) throw new Error('缺少 --base（APK 下载地址的前缀，例如 https://xxx.pages.dev）');
  if (!/^https:\/\//i.test(String(args.base).trim())) {
    throw new Error('--base 必须以 https:// 开头（例如 https://xxx.pages.dev）');
  }

  let apkPath = args.apk;
  if (!apkPath) {
    const candidates = [
      'release/chaincheck-' + version + '.apk',
      'android/build/chaincheck.apk',
    ];
    apkPath = candidates.map(function (p) { return path.join(ROOT, p); })
      .find(function (p) { return fs.existsSync(p); }) || '';
  } else if (!path.isAbsolute(apkPath)) {
    apkPath = path.join(ROOT, apkPath);
  }
  if (!apkPath || !fs.existsSync(apkPath)) {
    throw new Error('找不到 APK：先跑 bash android/build.sh --deploy，或用 -a 指定路径');
  }

  const apkName = path.basename(apkPath);
  const buf = fs.readFileSync(apkPath);
  const sha256 = crypto.createHash('sha256').update(buf).digest('hex');

  let notes = args.notes;
  if (args.notesFile) {
    notes = fs.readFileSync(path.resolve(ROOT, args.notesFile), 'utf8').trim();
  } else if (notes && !/\n/.test(notes)) {
    /* 允许 --notes 直接给一个已有的说明文件路径 */
    const maybe = path.resolve(ROOT, notes);
    if (fs.existsSync(maybe) && fs.statSync(maybe).isFile()) notes = fs.readFileSync(maybe, 'utf8').trim();
  }

  const versionCode = manifestVersionCode();
  if (!versionCode) throw new Error('读不到 AndroidManifest.xml 的 versionCode');

  const base = String(args.base).trim().replace(/\/+$/, '');
  const manifest = {
    versionCode: versionCode,
    versionName: version,
    url: base + '/' + apkName,
    size: buf.length,
    sha256: sha256,
    notes: notes,
    minVersionCode: Number(args.minVersionCode) || 0,
    publishedAt: new Date().toISOString().slice(0, 10),
  };

  fs.mkdirSync(args.outDir, { recursive: true });
  fs.writeFileSync(path.join(args.outDir, 'latest.json'), JSON.stringify(manifest, null, 2) + '\n');
  fs.copyFileSync(apkPath, path.join(args.outDir, apkName));

  console.log('版本  ' + version + '（versionCode ' + versionCode + '）');
  console.log('APK   ' + path.relative(ROOT, apkPath) + '（' + humanSize(buf.length) + '，sha256 ' + sha256.slice(0, 16) + '…）');
  console.log('清单  ' + path.relative(ROOT, path.join(args.outDir, 'latest.json')));
  console.log('输出  ' + path.relative(ROOT, args.outDir) + '/（latest.json + ' + apkName + '）');
  console.log('');
  console.log('下一步：把 ' + path.relative(ROOT, args.outDir) + '/ 里这两个文件上传到 Cloudflare Pages/R2，');
  console.log('并确认清单地址与 App 设置里的「更新地址」一致（默认写死在 web/src/lib/update.js）。');
})();
