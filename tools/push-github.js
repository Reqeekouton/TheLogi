#!/usr/bin/env node
/*
 * 走 api.github.com 提交改动（绕开 github.com:443 的连接问题）。
 * 用 Git Data API：建 blob → 建 tree → 建 commit → 移动分支。
 *
 * 用法（在项目根目录下）：
 *   node tools/push-github.js -m "提交说明" 文件1 文件2 ...
 *   node tools/push-github.js -m "提交说明" 本地路径:远端路径 ...   （两边不同名时）
 *   node tools/push-github.js -m "提交说明" --delete 远端路径 ...
 *
 * 本地路径按项目根目录解析；远端路径不带前导斜杠。
 * 未列出的文件保持原来的 blob，不动。
 */
'use strict';

const fs = require('fs');
const path = require('path');

const TOKEN = fs.readFileSync('/root/.github-token', 'utf8').trim();
const REPO = 'Reqeekouton/TheLogic';
const API = 'https://api.github.com';
const ROOT = require('path').join(__dirname, '..');

async function gh(pathUrl, opts) {
  const o = opts || {};
  const res = await fetch(API + pathUrl, {
    method: o.method || 'GET',
    headers: {
      Authorization: 'Bearer ' + TOKEN,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'Content-Type': 'application/json',
      'User-Agent': 'chaincheck-upload',
    },
    body: o.body,
  });
  const text = await res.text();
  if (!res.ok) {
    const hint = res.status === 401 ? '（令牌可能已被撤销，需要换一个新的）' : '';
    throw new Error(res.status + ' ' + pathUrl + ' → ' + text.slice(0, 300) + hint);
  }
  return text ? JSON.parse(text) : null;
}

function parseArgs(argv) {
  const out = { message: '', files: [], deletes: [] };
  let del = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '-m' || a === '--message') { out.message = argv[++i] || ''; continue; }
    if (a === '--delete' || a === '-d') { del = true; continue; }
    if (a === '--touch' || a === '-t') { out.touch = true; continue; }
    (del ? out.deletes : out.files).push(a);
  }
  if (!out.message) throw new Error('缺少提交说明：-m "…"');
  if (!out.files.length && !out.deletes.length) throw new Error('没有要提交的文件');
  return out;
}

(async function main() {
  const args = parseArgs(process.argv.slice(2));

  console.log('1/5 读取分支指针');
  const ref = await gh('/repos/' + REPO + '/git/ref/heads/main');
  const headSha = ref.object.sha;
  const headCommit = await gh('/repos/' + REPO + '/git/commits/' + headSha);
  console.log('    当前 HEAD ' + headSha.slice(0, 7));

  console.log('2/5 读取完整文件树');
  const tree = await gh('/repos/' + REPO + '/git/trees/' + headCommit.tree.sha + '?recursive=1');
  if (tree.truncated) throw new Error('文件树被截断，改用其他方式');
  const files = tree.tree.filter(function (e) { return e.type === 'blob'; });
  const byPath = new Map(files.map(function (f) { return [f.path, f]; }));
  console.log('    ' + files.length + ' 个文件');

  console.log('3/5 组装新文件树');
  const pairs = args.files.map(function (spec) {
    const i = spec.indexOf(':');
    const local = i === -1 ? spec : spec.slice(0, i);
    const remote = i === -1 ? spec : spec.slice(i + 1);
    return { local: local, remote: remote };
  });
  const changed = new Set(
    pairs.map(function (p) { return p.remote; }).concat(args.deletes).map(function (p) {
      return p.replace(/^\.\//, '').replace(/^\/+/, '');
    })
  );

  const entries = files
    .filter(function (f) { return !changed.has(f.path); })
    .map(function (f) { return { path: f.path, mode: f.mode, type: 'blob', sha: f.sha }; });

  for (const pair of pairs) {
    const clean = pair.remote.replace(/^\.\//, '').replace(/^\/+/, '');
    const abs = path.join(ROOT, pair.local);
    if (!fs.existsSync(abs)) throw new Error('本地找不到：' + abs);
    const buf = fs.readFileSync(abs);
    const blob = await gh('/repos/' + REPO + '/git/blobs', {
      method: 'POST',
      body: JSON.stringify({ content: buf.toString('base64'), encoding: 'base64' }),
    });
    const mode = (fs.statSync(abs).mode & 0o111) ? '100755' : '100644';
    entries.push({ path: clean, mode, type: 'blob', sha: blob.sha });
    console.log('    ' + (byPath.has(clean) ? '更新' : '新增') + ' ' + clean + '（' + buf.length + ' 字节）');
  }

  args.deletes.forEach(function (d) {
    console.log('    删除 ' + d);
  });

  const newTree = await gh('/repos/' + REPO + '/git/trees', {
    method: 'POST',
    body: JSON.stringify({ tree: entries }),
  });
  console.log('    新树 ' + newTree.sha.slice(0, 7) + '，' + entries.length + ' 项');

  console.log('4/5 建提交');
  const newCommit = await gh('/repos/' + REPO + '/git/commits', {
    method: 'POST',
    body: JSON.stringify({
      message: args.message,
      tree: newTree.sha,
      parents: [headSha],
      author: { name: '任亚墨', email: 'rymingenu@outlook.com' },
      committer: { name: '任亚墨', email: 'rymingenu@outlook.com' },
    }),
  });
  console.log('    ' + newCommit.sha.slice(0, 7));

  console.log('5/5 移动 main 分支');
  const updated = await gh('/repos/' + REPO + '/git/refs/heads/main', {
    method: 'PATCH',
    body: JSON.stringify({ sha: newCommit.sha, force: false }),
  });
  console.log('    main → ' + updated.object.sha.slice(0, 7));
  console.log('完成');
})().catch(function (e) {
  console.error('失败：' + e.message);
  process.exit(1);
});
