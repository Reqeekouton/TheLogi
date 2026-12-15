# 工程标准

> 2026-12-15 负责人定：往后按对应平台 / 生态的标准做法做，不再为省事用非标准绕法；
> 遇到环境或依赖问题先说明，由负责人协助解决。
>
> **1.0.2-alpha 已按本文改造完成**：Capacitor 8.7.1 + Gradle 8.14.3 / AGP 8.13；
> 多文件前端、本地 https 源、CapacitorHttp 原生桥。1.0.1-alpha 的「单个内联 HTML +
> `file://` + `setAllowUniversalAccessFromFileURLs`」已换掉。之后继续保持本文要求。

## 一、H5 / WebView

- APK 里的前端用**多文件**构建产物：`index.html` + `assets/`（JS / CSS / 图片），不再把整站内联成一个 HTML 塞进 APK。
- WebView 从**本地 https 源**加载：Capacitor 的本地服务，或 AndroidX `WebViewAssetLoader`；不用 `file://`。
- 不开启 `setAllowFileAccessFromFileURLs` / `setAllowUniversalAccessFromFileURLs` 这类放宽；文件访问按最小需要设置。
- 跨域请求走标准做法：CapacitorHttp / 原生 HTTP 桥，或使用带正确 CORS 头的接口；**不再靠 WebView 放宽跨域**。AI 请求和 `latest.json` 更新检查都要覆盖。
- 文件选择、分享、保存、打开系统浏览器、剪贴板等原生能力走标准桥接。
- 外部网络请求只用 HTTPS（本地开发地址除外）。
- 单文件 `dist/chaincheck.html` 只作为浏览器离线版保留，APK 不再使用。
- 唯一例外：为迁移 1.0.1 的本地数据，启动时用一次隐藏 WebView 读旧 `file://` 源下的
  localStorage（迁移页 `android/app/src/main/assets/app.html`，只读数据、不承载界面、用完即毁）；
  后续版本可以移除。

## 二、Android 与构建

- 用标准工具链：**Capacitor + Gradle** 为首选（Capacitor 工程自带标准 Android 构建）。
  如果某个标准组件在当前环境走不通，优先解决环境；改用其他官方组件（如 AndroidX `WebViewAssetLoader` + Gradle）可以，
  但不能退回单文件内联、`file://`、全放行这类做法。
- 手写 `javac → d8 → aapt2` 构建脚本只作为没有标准方案时的明确例外，并写清理由。
- 依赖用官方 / 社区标准库和插件，能用现成标准插件的不自己造。
- 权限保持最小；签名密钥（`android/debug.keystore`）继续保留并备份，换签名老用户只能卸载重装。

## 三、网络与数据

- 更新清单、APK 下载走 HTTPS；下载交系统浏览器，不静默安装。
- API Key 只存本机，不写进日志全文、不放进仓库、不放进更新清单。
- 不绕过 TLS / 证书校验，不关闭同源 / 跨域安全策略。
- 数据格式（IR、`latest.json`）按公开、可校验的 schema 来；破坏性变更升版本。

## 四、判定内核

沿用 `kernel/CONTRACT.md` 的既有红线，不因界面或打包改造而改动。

## 五、1.0.2-alpha 验收

- [x] APK 内是 `index.html` + 独立的 JS / CSS 文件；没有内联整站的单文件（已解包核对）。
- [ ] 页面由本地 https 源加载（代码是 Capacitor 8 的 https 本地源；真机待验）。
- [x] 应用代码里没有 `setAllowFileAccessFromFileURLs` / `setAllowUniversalAccessFromFileURLs`。
- [ ] 真机上：AI 连接测试、抽取、内核检查、更新检查都能正常发请求（真机待验）。
- [ ] 文件选择、保存 / 导出、分享、打开系统浏览器、日志导出可用（真机待验）。
- [x] 标准构建（Capacitor + Gradle）能出 APK；versionCode 12（已出包并核对签名）。
- [x] 单文件浏览器版仍能构建；`npm run all` 全绿。
