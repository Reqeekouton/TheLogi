#!/usr/bin/env node
/*
 * 一键把更新文件上传到 Cloudflare Pages（项目 thelogi-updates）。
 *
 * 做的事：
 *   1. 生成 dist/update/（调用 publish-update.js：lastest.json + chaincheck-<版本>.apk）
 *   2. 把这两个文件复制到一个只含它们的干净目录（wrangler pages deploy 会把目录内容整体上传）
 *   3. 调 npx wrangler pages deploy <目录> --project-name <项目> --branch <分支>
 *   4. 上传完用 curl 校验线上 lastest.json 的 versionCode / versionName 是否对得上
 *
 * 用法（在项目根目录下）：
 *   node tools/upload-cf.js                              # 用 package.json 的版本号 + 默认说明文件
 *   node tools/upload-cf.js --version 1.0.6-alpha
 *   node tools/upload-cf.js --apk release/chaincheck-1.0.6-alpha.apk --notes-file docs/RELEASE-1.0.6-alpha.md
 *   node tools/upload-cf.js --project thelogi-updates --branch main --base https://thelogi-updates.pages.dev
 *   node tools/upload-cf.js --dry                        # 只生成文件并打印将执行的上传命令
 *
 * 认证：
 *   优先用环境变量 CLOUDFLARE_API_TOKEN / CLOUDFLARE_ACCOUNT_ID；
 *   或先 `npx wrangler login`（OAuth 登录）。
 *   令牌也可以写在 ~/.cloudflare-token 文件里（一行 token，一行 accountId 可选），脚本会自动读。
 *
 * 说明：只上传本版本的 lastest.json 与 APK 两个文件；目录每次新建，不会把旧 APK 带上去。
 */
'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const DEFAULT_PROJECT = 'thelogi-updates';
const DEFAULT_BRANCH = 'main';
const DEFAULT_BASE = 'https://thelogi-updates.pages.dev';

function parseArgs(argv) {
  const out = {
    version: '', apk: '', notesFile: '', base: DEFAULT_BASE,
    project: DEFAULT_PROJECT, branch: DEFAULT_BRANCH, dry: false, help: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '-v' || a === '--version') { out.version = argv[++i] || ''; continue; }
    if (a === '-a' || a === '--apk') { out.apk = argv[++i] || ''; continue; }
    if (a === '-n' || a === '--notes-file') { out.notesFile = argv[++i] || ''; continue; }
    if (a === '-b' || a === '--base') { out.base = argv[++i] || DEFAULT_BASE; continue; }
    if (a === '-p' || a === '--project') { out.project = argv[++i] || DEFAULT_PROJECT; continue; }
    if (a === '--branch') { out.branch = argv[++i] || DEFAULT_BRANCH; continue; }
    if (a === '--dry') { out.dry = true; continue; }
    if (a === '-h' || a === '--help') { out.help = true; continue; }
    throw new Error('不认识的参数：' + a);
  }
  return out;
}

function pkgInfo() {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
    return { version: pkg.version || '', code: Number(pkg.versionCode) || 0 };
  } catch (e) {
    return { version: '', code: 0 };
  }
}

/* 读 Cloudflare 令牌：环境变量优先，其次 ~/.cloudflare-token（第一行 token，第二行 accountId）。 */
function loadCfEnv() {
  const env = { ...process.env };
  if (env.CLOUDFLARE_API_TOKEN && env.CLOUDFLARE_ACCOUNT_ID) return env;
  const file = path.join(os.homedir(), '.cloudflare-token');
  try {
    const lines = fs.readFileSync(file, 'utf8').split('\n').map(function (l) { return l.trim(); }).filter(Boolean);
    if (lines[0] && !env.CLOUDFLARE_API_TOKEN) env.CLOUDFLARE_API_TOKEN = lines[0];
    if (lines[1] && !env.CLOUDFLARE_ACCOUNT_ID) env.CLOUDFLARE_ACCOUNT_ID = lines[1];
  } catch (e) { /* 没有文件就用 wrangler 自己的登录态 */ }
  return env;
}

function run(cmd, args, opts) {
  const o = opts || {};
  console.log('$ ' + cmd + ' ' + args.join(' '));
  return execFileSync(cmd, args, {
    cwd: ROOT, stdio: o.inherit === false ? 'pipe' : 'inherit', env: o.env || process.env,
    encoding: 'utf8', timeout: o.timeout || 300000,
  });
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log(fs.readFileSync(__filename, 'utf8').split('*/')[0].replace(/^[\s\S]*?\/\*\s*/, '').trim());
    return;
  }
  const info = pkgInfo();
  const version = args.version || info.version;
  if (!version) throw new Error('读不到版本号：用 --version 指定，或检查 package.json');
  const notesFile = args.notesFile || ('docs/RELEASE-' + version + '.md');
  const notesAbs = path.resolve(ROOT, notesFile);
  if (!fs.existsSync(notesAbs)) {
    throw new Error('找不到发版说明：' + notesFile + '（用 --notes-file 指定）');
  }
  if (!/^https:\/\//i.test(args.base)) throw new Error('--base 必须以 https:// 开头');

  console.log('版本 ' + version + '（versionCode ' + info.code + '）');
  console.log('说明 ' + notesFile);
  console.log('目标 ' + args.base + ' · 项目 ' + args.project + ' · 分支 ' + args.branch);

  /* 1. 生成 dist/update/ */
  console.log('\n[1/4] 生成更新清单');
  const genArgs = [path.join(ROOT, 'tools', 'publish-update.js'), '--base', args.base, '--notes-file', notesFile];
  if (args.version) genArgs.push('--version', args.version);
  if (args.apk) genArgs.push('--apk', args.apk);
  run(process.execPath, genArgs);

  const upd = path.join(ROOT, 'dist', 'update');
  if (!fs.existsSync(path.join(upd, 'lastest.json'))) throw new Error('dist/update/lastest.json 没生成出来');
  const apkName = 'chaincheck-' + version + '.apk';
  if (!fs.existsSync(path.join(upd, apkName))) throw new Error('dist/update/ 里没有 ' + apkName);

  /* 2. 准备只含两个文件的干净上传目录 */
  console.log('\n[2/4] 准备上传目录');
  const stage = path.join(ROOT, 'dist', 'update-upload');
  fs.rmSync(stage, { recursive: true, force: true });
  fs.mkdirSync(stage, { recursive: true });
  for (const f of ['lastest.json', apkName]) {
    fs.copyFileSync(path.join(upd, f), path.join(stage, f));
    console.log('  ' + f + '（' + fs.statSync(path.join(stage, f)).size + ' 字节）');
  }
  /* 顺便给手机下载目录留一份，方便用户手动看/传 */
  const phoneDir = '/sdcard/Download/DSH-Go/' + 'chaincheck-' + version + '-cf';
  try {
    fs.mkdirSync(phoneDir, { recursive: true });
    for (const f of ['lastest.json', apkName]) fs.copyFileSync(path.join(stage, f), path.join(phoneDir, f));
    console.log('  已复制到 ' + phoneDir);
  } catch (e) { /* 手机目录不可写就算了 */ }

  /* 3. 上传 */
  console.log('\n[3/4] 上传到 Cloudflare Pages');
  const env = loadCfEnv();
  const envWithToken = !!(env.CLOUDFLARE_API_TOKEN && env.CLOUDFLARE_ACCOUNT_ID);
  if (!envWithToken) console.log('  未提供 CLOUDFLARE_API_TOKEN/ACCOUNT_ID，将依赖 wrangler login 的登录态');
  const wranglerArgs = [
    'wrangler', 'pages', 'deploy', stage,
    '--project-name', args.project, '--branch', args.branch,
  ];
  if (args.dry) {
    console.log('  （--dry）将执行：npx ' + wranglerArgs.join(' '));
  } else {
    try {
      run('npx', ['--yes', ...wranglerArgs], { env });
    } catch (e) {
      const msg = String((e && e.stderr) || (e && e.message) || e);
      if (/not authenticated|login/i.test(msg)) {
        throw new Error('wrangler 未登录：请设置 CLOUDFLARE_API_TOKEN + CLOUDFLARE_ACCOUNT_ID 环境变量，或先运行 npx wrangler login');
      }
      throw e;
    }
  }

  /* 4. 校验线上清单 */
  console.log('\n[4/4] 校验线上清单');
  if (args.dry) {
    console.log('  （--dry）跳过校验');
    console.log('\n完成（dry-run）');
    return;
  }
  const url = args.base.replace(/\/+$/, '') + '/lastest.json';
  let manifest = null;
  for (let i = 0; i < 10; i += 1) {
    try {
      const r = execFileSync('curl', ['-s', '-m', '15', url], { encoding: 'utf8' });
      manifest = JSON.parse(r);
      if (manifest && manifest.versionCode) break;
    } catch (e) { /* 稍后重试 */ }
    if (i === 0) execFileSync('sleep', ['2']);
  }
  if (!manifest || !manifest.versionCode) throw new Error('拿不到线上清单：' + url);
  console.log('  线上 ' + manifest.versionCode + ' / ' + manifest.versionName);
  console.log('  ' + manifest.url);
  if (manifest.versionName !== version) {
    throw new Error('线上版本 ' + manifest.versionName + ' 与目标 ' + version + ' 不一致');
  }
  console.log('\n完成：已上传并确认 ' + version);
}

try {
  main();
} catch (e) {
  console.error('失败：' + (e && e.message ? e.message : e));
  process.exit(1);
}
