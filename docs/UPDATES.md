# 更新检测：lastest.json 方案与实现路径

> 适用于 1.0.1-alpha 起的 APK。仓库里的代码、测试、生成脚本已经就绪；
> 剩下的是把清单托管出去，再把它告诉 App。托管沿用之前定的 **Cloudflare Pages**（R2 也行）。
>
> 清单文件名是 **`lastest.json`**（多了一个 s）：2026-12-15 在 Cloudflare 上定下的拼写，将错就错，不再改回 `latest`。

## 一、方案

### 1. 整条链路

```
发布机（本仓库）                        Cloudflare Pages / R2              手机 App
bash android/build.sh --deploy    →    lastest.json                   →   启动自动查（成功后 24h 内不重复）
node tools/publish-update.js           chaincheck-<版本>.apk             设置里手动查
（固定一个 https 地址）                 fetch 清单 → 比 versionCode
                                                                        更大 → 提示 + 「去下载」
                                                                        → 系统浏览器 → 系统安装
```

原则：

- 只比 `versionCode`（整数）。不大于本机的一律忽略，防降级。
- 发现新版本时弹窗（现在下载 / 稍后下载 / 跳过本次更新）；只跳系统浏览器下载；APK 由系统安装器安装（签名不一致会直接装不上）。
- 「跳过本次更新」记在该 versionCode 上，之后不再为这个版本弹窗。
- 清单是纯静态文件、固定 URL，没有后端、没有数据库。
- 更新检测失败（没网、清单 404、JSON 坏了）只写日志，不影响 App 正常使用。

### 2. lastest.json 字段

```json
{
  "versionCode": 12,
  "versionName": "1.0.2-alpha",
  "url": "https://<你的域名>/chaincheck-1.0.2-alpha.apk",
  "size": 206000,
  "sha256": "……",
  "notes": "这一版改了什么",
  "minVersionCode": 0,
  "publishedAt": "2026-12-20"
}
```

| 字段 | 必需 | 客户端怎么用 |
| --- | --- | --- |
| `versionCode` | 是 | **唯一参与比较的字段**。不是有效正整数 → 整份清单判错；不大于本机 → 已是最新 |
| `versionName` | 建议 | 横幅、设置里显示的新版本名 |
| `url` | 是 | 「去下载」交给系统浏览器；只接受 http / https |
| `notes` | 否 | 设置页显示原文 |
| `size` | 否 | 供人工核对；App 当前不显示 |
| `sha256` | 否 | 供人工核对；App 当前不校验（真正兜底的是安卓签名校验） |
| `minVersionCode` | 否 | 预留字段，当前版本不读取，先别依赖 |
| `publishedAt` | 否 | 发布日期，供人看 |

客户端行为（`web/src/lib/update.js`）：

- 清单地址必须是 `https://`；没配置地址时不发请求，显示「未配置更新地址」。
- 启动时自动查，手动查不受限制；自动查成功后 24 小时内不重复。
- 请求 5 秒超时，`cache: 'no-store'`；HTTP 失败、不是 JSON、没有有效 `versionCode` 都只记日志。
- 发现新版本：第一页出横幅，设置页显示版本和说明；同版本点掉后不再弹（`dismissedCode` 记在 `chaincheck.update.v1`），更高版本会重新弹。
- 下载：优先用 Capacitor AppLauncher 交给系统浏览器，备选 `window.open()`。

### 3. 托管（Cloudflare Pages，首选）

1. Cloudflare 控制台 → Workers & Pages → 创建 → Pages → **Direct Upload**（不需要连 Git）。
2. 项目名例如 `thelogi-updates`；部署后地址是 `https://thelogi-updates.pages.dev`。
3. 上传 `dist/update/` 里的两个文件（`lastest.json` 和 APK）。
4. 清单地址 = `https://thelogi-updates.pages.dev/lastest.json`。
5. 以后更新：重新生成 `dist/update/`，在同一个项目里再上传一次（覆盖）。每次上传是一个新部署。

可选命令行：`npx wrangler pages deploy dist/update --project-name chaincheck-updates`
（需要 `wrangler login` 或 `CLOUDFLARE_API_TOKEN`；这里没实测）。

**1.0.6 起用一条命令搞定**：`node tools/upload-cf.js`
（自动生成 `dist/update/`、只带本版 `lastest.json` + APK 上传到 `thelogi-updates`、再校验线上清单）。
令牌放 `~/.cloudflare-token`（第一行 token，第二行 accountId）或环境变量 `CLOUDFLARE_API_TOKEN` / `CLOUDFLARE_ACCOUNT_ID`。

备选 **Cloudflare R2**：建桶 → 打开 Public access（或绑定自定义域名）→ 把两个文件传到桶根目录 → 清单地址为 `https://<公开域名>/lastest.json`。用 R2 时建议给 `lastest.json` 配 `Cache-Control: no-cache`，改完立刻生效。

### 4. 地址写在哪

- **现装的 1.0.2-alpha**：默认地址已写死（见下）；设置里填的地址优先。原来的 `latest` 拼写已按 Cloudflare 上的 `lastest` 将错就错。
- **以后发的新 APK**：`web/src/lib/update.js` 的 `DEFAULT_MANIFEST_URL` 已经是 `https://thelogi-updates.pages.dev/lastest.json`，不用再改；只有换域名才需要。

## 二、实现路径（从现在到能用）

**仓库侧已经完成**：客户端检测、设置里的地址与手动查、Android 桥（`open` / `versionCode`）、生成脚本 `tools/publish-update.js`、界面测试。

**还没做的**：建 Cloudflare 项目并上传（要你的账号）、把最终域名写进默认地址、真机冒烟。

### 第 1 步：生成清单

```bash
bash android/build.sh --deploy        # 已有 release/chaincheck-1.0.2-alpha.apk 时可跳过
node tools/publish-update.js \
  --base https://thelogi-updates.pages.dev \
  --notes-file docs/RELEASE-1.0.2-alpha.md
```

产物在 `dist/update/`：`lastest.json`（`versionCode` 从 `package.json` 读，`size` / `sha256` 从 APK 算）+ APK。

这一份的 `versionCode` 是 12，与现在的 1.0.2-alpha 相同，所以装上后查出来应该是「已是最新」——正常。

### 第 2 步：建 Pages、上传、核对

按上面「3. 托管」建项目并上传 `dist/update/` 的内容，然后用浏览器打开：

- `https://thelogi-updates.pages.dev/lastest.json` → 能看到 JSON；
- JSON 里的 `url` → 能下载到 APK。

### 第 3 步：在手机上验证

1. 打开 App → 设置 → 关于与更新 → 更新地址，填 `https://thelogi-updates.pages.dev/lastest.json`，保存。
2. 点「检查更新」，应显示「已是最新」。
3. 验证「发现新版本」：临时把清单的 `versionCode` 改成 12（`url` 仍指向现有 APK），另放在同一个 Pages 项目的 `test/lastest.json`，把手机上的地址改成它。确认第一页出现横幅、点「去下载」能拉起系统浏览器。验证完把手机地址换回正式清单。
4. 再开一次 App：自动查不会立即重复请求（24 小时节流）；关掉网络再手动查应只报失败、不影响使用。

### 第 4 步：把默认地址写死（留给下一版）

`web/src/lib/update.js` 的 `DEFAULT_MANIFEST_URL` 已写死为 `https://thelogi-updates.pages.dev/lastest.json`。
换域名或文件位置时才需要改；设置里填的地址仍然优先。

### 以后每次发版

1. 改 `package.json` 的 `version` 和 `versionCode`（Gradle 和前端都从这里读）。
2. `bash android/build.sh --deploy`
3. `node tools/publish-update.js --base https://你的域名 --notes-file docs/RELEASE-<版本>.md`
4. 把 `dist/update/` 里的 `lastest.json` 和新 APK 上传到同一个 Pages 项目。
5. 浏览器确认 `lastest.json` 的 `versionCode` 已变；App 启动自动查或手动查应命中。

### 回滚

- **新包有问题**：重新上传上一版的 `lastest.json`（`versionCode` 更小），App 不会提示降级。已经装了坏版本的人，需要等一个 `versionCode` 更高的修复包覆盖安装。
- **清单本身坏了**：App 只显示检查失败，不影响使用；修好 JSON 重新上传即可。

## 三、验收清单

- [ ] 浏览器打开清单地址看到合法 JSON，`url` 能下载到 APK。
- [ ] App 里保存地址并手动检查 →「已是最新」（versionCode 等于本机）。
- [ ] 临时清单 versionCode 更大 → 第一页出现横幅；「去下载」拉起系统浏览器。
- [ ] 断网时检查 → 只报失败并写日志，其他功能可用。
- [ ] 覆盖安装新 APK 成功（同签名）。

## 四、安全红线

- 清单与 APK 都用 https；清单里不放任何密钥。
- 下载交系统浏览器，安装交系统；App 不下载、不静默安装。
- APK 必须与已安装版本同签名（`android/debug.keystore`）——这个 key 要备份；换签名老用户只能卸载重装。
- `sha256` 只给人工核对，真正的兜底是安卓签名校验。
- 这是「提醒更新」，不是强制更新；`minVersionCode` 当前没有强制逻辑。
