# 更新检测怎么搭（Cloudflare Pages / R2）

App 的更新检测读一份静态的 `latest.json`，按 `versionCode` 比较，只提示、只跳系统浏览器下载；**不内置下载、不静默安装**。

## 更新清单长这样

```json
{
  "versionCode": 12,
  "versionName": "1.0.2-alpha",
  "url": "https://你的域名/chaincheck-1.0.2-alpha.apk",
  "size": 206000,
  "sha256": "……",
  "notes": "这一版改了什么",
  "minVersionCode": 0,
  "publishedAt": "2026-12-20"
}
```

- 比较只用 `versionCode`（整数）；不大于本地的忽略，防降级。
- `versionCode < minVersionCode` 时 App 显示「必须更新」的更强提示（仍然只是提示）。

## 生成清单

```bash
bash android/build.sh --deploy
node tools/publish-update.js --base https://你的域名 \
  --notes docs/RELEASE-1.0.2-alpha.md
```

产物在 `dist/update/`：

- `latest.json`
- `chaincheck-<版本>.apk`

脚本会从 `AndroidManifest.xml` 读 `versionCode`，从 APK 算 sha256 与大小。

## 上传到 Cloudflare

### 方式 A：Cloudflare Pages（最简单）

1. 登录 Cloudflare 控制台 → Workers & Pages → 创建 → Pages → **Direct Upload**（不需要 Git 连接）。
2. 项目名填一个，例如 `chaincheck-updates`；上传 `dist/update/` 目录里的两个文件。
3. 部署后得到 `https://chaincheck-updates.pages.dev`。
4. 清单地址就是 `https://chaincheck-updates.pages.dev/latest.json`。

以后更新：重新生成 `dist/update/`，在同一个 Pages 项目里再上传一次（覆盖这两个文件）。

### 方式 B：Cloudflare R2

1. R2 → 创建存储桶，例如 `chaincheck-updates`。
2. 打开 Public access（或绑定自定义域名）。
3. 上传 `dist/update/` 里的两个文件到桶根目录。
4. 清单地址为 `https://<公开访问域名>/latest.json`。

## 把地址告诉 App

两种办法任选：

1. **写死默认地址**：改 `web/src/lib/update.js` 的 `DEFAULT_MANIFEST_URL`，然后重新打 APK；
2. **设置里改**：App 的「设置 → 关于与更新 → 更新地址」填清单地址并保存（存本机，方便测试）。

两处都没有时，App 显示「未配置更新地址」，不会去请求任何地址。

## 安全检查

- 清单地址必须是 `https://`；`http://` 会被拒绝。
- 下载由系统浏览器完成，安装由系统完成；**APK 必须与已安装版本同签名**（Android 只允许同签名覆盖安装）。
- 所以 `android/debug.keystore` 要备份好；签名变了老用户只能卸载重装。
- 清单里的 `sha256` 是给人工核对用的；真正的兜底是安卓的签名校验。

## 验证清单（真机）

在浏览器里打开 `https://你的域名/latest.json`，能看到 JSON 说明地址可用。
在 App 里「设置 → 关于与更新 → 检查更新」应提示新版本；「去下载」会拉起系统浏览器。
