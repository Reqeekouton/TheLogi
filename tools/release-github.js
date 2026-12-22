#!/usr/bin/env node
/*
 * 发布到 GitHub Releases（APK 挂在 Releases，不进仓库）。
 *
 * 用法（在项目根目录下）：
 *   node tools/release-github.js                        # 按 package.json 版本发版
 *   node tools/release-github.js -v 1.0.2-alpha         # 指定版本
 *   node tools/release-github.js -a release/chaincheck-1.0.2-alpha.apk
 *   node tools/release-github.js --notes-file docs/NOTES-1.0.0-alpha.md
 *   node tools/release-github.js --draft                # 先存草稿，人工检查后再公开
 *   node tools/release-github.js --prerelease=false     # 当正式版发（默认 alpha/beta 算预发布）
 *   node tools/release-github.js --keep-notes           # 只换附件，不动已有说明与标题
 *
 * 默认行为：
 *   - 版本从 package.json 的 version 读
 *   - tag 用 v<version>，标题用 <version>
 *   - APK 默认找 release/chaincheck-<version>.apk，
 *     找不到再试 android/app/build/outputs/apk/release/app-release.apk
 *   - 同名版本已存在时复用那个 Release：更新说明、替换同名附件（可重复发版）
 */
'use strict';

const fs = require('fs');
const path = require('path');

const TOKEN = fs.readFileSync('/root/.github-token', 'utf8').trim();
const REPO = 'Reqeekouton/TheLogic';
const API = 'https://api.github.com';
const UPLOAD = 'https://uploads.github.com';
const ROOT = path.join(__dirname, '..');

function pkgVersion() {
  try {
    return JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
  } catch (e) {
    return '';
  }
}

async function gh(url, opts) {
  const o = opts || {};
  const res = await fetch(url.startsWith('http') ? url : API + url, {
    method: o.method || 'GET',
    headers: {
      Authorization: 'Bearer ' + TOKEN,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'Content-Type': o.contentType || 'application/json',
      'User-Agent': 'chaincheck-release',
    },
    body: o.body,
    redirect: 'follow',
  });
  const text = await res.text();
  if (!res.ok) {
    const hint = res.status === 401
      ? '（令牌可能已被撤销，需要换一个新的）'
      : res.status === 403
        ? '（令牌缺少 Contents: Read and write 权限，或触发了限流）'
        : res.status === 404
          ? '（Release 或附件不存在）'
          : '';
    throw new Error(res.status + ' → ' + text.slice(0, 400) + hint);
  }
  return text ? JSON.parse(text) : null;
}

function parseArgs(argv) {
  const out = { version: '', apk: '', notes: '', notesFile: '', draft: false, prerelease: null, keepNotes: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '-v' || a === '--version') { out.version = argv[++i] || ''; continue; }
    if (a === '-a' || a === '--apk') { out.apk = argv[++i] || ''; continue; }
    if (a === '-n' || a === '--notes') { out.notes = argv[++i] || ''; continue; }
    if (a === '--notes-file') { out.notesFile = argv[++i] || ''; continue; }
    if (a === '--draft') { out.draft = true; continue; }
    if (a === '--keep-notes') { out.keepNotes = true; continue; }
    if (a === '--prerelease') { out.prerelease = true; continue; }
    if (a === '--prerelease=false') { out.prerelease = false; continue; }
    if (a === '-h' || a === '--help') { out.help = true; continue; }
    throw new Error('不认识的参数：' + a);
  }
  return out;
}

function humanSize(n) {
  return n < 1024 * 1024
    ? (n / 1024).toFixed(1) + ' KB'
    : (n / 1024 / 1024).toFixed(1) + ' MB';
}

(async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    const header = fs.readFileSync(__filename, 'utf8').split('*/')[0]
      .replace(/^[\s\S]*?\/\*\s*/, '')
      .replace(/^\s*\* ?/gm, '')
      .trim();
    console.log(header);
    return;
  }

  const version = args.version || pkgVersion();
  if (!version) throw new Error('读不到版本号：用 -v 指定，或检查 package.json');
  const tag = 'v' + version;
  // alpha / beta 默认算预发布，正式版不勾
  const prerelease = args.prerelease === null ? /alpha|beta|rc/i.test(version) : args.prerelease;

  let apkPath = args.apk;
  if (!apkPath) {
    const candidates = [
      'release/chaincheck-' + version + '.apk',
      'android/app/build/outputs/apk/release/app-release.apk',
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
  const apkBuf = fs.readFileSync(apkPath);

  let notes = args.notes;
  if (args.notesFile) {
    notes = fs.readFileSync(path.resolve(ROOT, args.notesFile), 'utf8').trim();
  }
  if (!notes) {
    notes = [
      '## 链检 ' + version,
      '',
      '- 下载 `' + apkName + '`（' + humanSize(apkBuf.length) + '）直接安装',
      '- 需要 Android 7.0 及以上',
      '',
      '详细改动见仓库 README 对应版本一节。',
    ].join('\n');
  }

  console.log('版本 ' + version + '（tag ' + tag + '，' + (prerelease ? '预发布' : '正式版') + '）');
  console.log('APK  ' + path.relative(ROOT, apkPath) + '（' + humanSize(apkBuf.length) + '）');

  console.log('1/4 查找是否已有同名 Release');
  let release = null;
  try {
    release = await gh('/repos/' + REPO + '/releases/tags/' + tag);
    console.log('    已有 ' + tag + '（#' + release.id + '），复用并更新');
  } catch (e) {
    if (!/404/.test(e.message)) throw e;
    console.log('    没有，稍后新建');
  }

  console.log('2/4 写入 Release 说明');
  if (release) {
    if (args.keepNotes) {
      console.log('    保持原说明与标题不变');
    } else {
      release = await gh('/repos/' + REPO + '/releases/' + release.id, {
        method: 'PATCH',
        body: JSON.stringify({ name: version, body: notes, prerelease: prerelease, draft: args.draft }),
      });
    }
  } else {
    release = await gh('/repos/' + REPO + '/releases', {
      method: 'POST',
      body: JSON.stringify({
        tag_name: tag,
        target_commitish: 'main',
        name: version,
        body: notes,
        draft: args.draft,
        prerelease: prerelease,
      }),
    });
  }
  console.log('    ' + release.html_url);

  console.log('3/4 清理旧附件');
  const assets = release.assets || [];
  const stale = assets.filter(function (a) { return a.name === apkName; });
  for (const a of stale) {
    await gh('/repos/' + REPO + '/releases/assets/' + a.id, { method: 'DELETE' });
    console.log('    删除旧 ' + a.name);
  }
  if (!stale.length) console.log('    无需清理');

  console.log('4/4 上传 APK');
  // 附件按扩展名给正确的 MIME：
  //   .apk 用 application/vnd.android.package-archive，GitHub 才会显示成安卓安装包、
  //   点一下直接下载；用 application/octet-stream 会先跳到中间页，要多点一次。
  const MIME_BY_EXT = {
    '.apk': 'application/vnd.android.package-archive',
    '.html': 'text/html; charset=utf-8',
    '.json': 'application/json',
    '.md': 'text/markdown; charset=utf-8',
    '.txt': 'text/plain; charset=utf-8',
    '.zip': 'application/zip',
  };
  const ext = path.extname(apkName).toLowerCase();
  const mime = MIME_BY_EXT[ext] || 'application/octet-stream';
  const uploaded = await gh(
    UPLOAD + '/repos/' + REPO + '/releases/' + release.id + '/assets?name=' + encodeURIComponent(apkName),
    {
      method: 'POST',
      contentType: mime,
      body: apkBuf,
    }
  );
  console.log('    ' + uploaded.name + '（' + humanSize(uploaded.size) + '，' + (uploaded.content_type || mime) + '）');
  console.log('    下载 ' + uploaded.browser_download_url);

  console.log('');
  console.log('完成：' + release.html_url);
  if (args.draft) console.log('注意：这是草稿，需要到网页上点「Publish release」才对外可见。');
})().catch(function (e) {
  console.error('失败：' + (e && e.message ? e.message : e));
  process.exit(1);
});
