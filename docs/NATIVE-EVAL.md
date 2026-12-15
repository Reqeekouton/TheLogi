# 原生开发可行性评估（1.0.1-alpha；1.0.2-alpha 补注）

> 1.0.2-alpha 补注：环境已补上 Gradle、JDK 21、Android SDK 36，APK 已迁到 Capacitor + Gradle；
> 下面「没有 Gradle / 手工链」的描述是 1.0.1 时的评估，保留作历史。结论仍是**原生重写不启动**。

结论：**现在不启动原生重写，列为待办。**

评估时（2026-12）这台手机上的实际条件：

- **没有 Gradle**，没有 `~/.gradle`，**没有 kotlinc**
- Android SDK 只有 `platforms/android-34`、`build-tools/34.0.0`、`cmdline-tools`
- 内存 11 GB（可用约 4.4 GB）、8 核、Java 17、Node 24
- 现有 APK 不走 Gradle：javac → d8 → aapt2 → zipalign → apksigner 的**手工链**，构建约几秒

## 三条路各自的代价

### A. Kotlin + Jetpack Compose（最“现代原生”）

需要 Gradle + Android Gradle Plugin + Kotlin 编译器 + AndroidX/Compose 依赖。这台手机要先装 Gradle、下载大量依赖，构建慢且有内存风险。

更关键的是：**内核 7 个文件、2315 行 JS 也要用 Kotlin 重写**（core 的方言、引文定位、日历、storyTime；check 的约束求解与时间求值；smt、memory、adjudicate、report），
现有 52 项契约、13 篇语料、z3 13/13 交叉验证、39 项界面测试都要重建。

### B. 纯 Java + Android View 系统（可沿用手工链）

不需要 AndroidX/Compose，可以用现有手工链构建。但界面要全部手写（1243 行 JS + 140 行 HTML + 122 行 CSS 换一种写法），
内核与报告逻辑仍然得重写一遍。工作量至少 3 倍，收益只有「启动快一点、不依赖 WebView」。

### C. 混合：原生外壳 + JS 内核

壳走原生（WebView 或 JS 引擎），判定内核继续用 JS。其实**现在就是这个形态**（MainActivity 是原生壳，内核是 JS）。
如果将来要换壳，最现实的是换成 Capacitor（需要 Gradle，见上），而不是全量重写。

## 收益与成本对照

| 收益 | 是否值得 |
|---|---|
| 启动快一点 | 不明显：现有单文件 191 KB，本地加载 |
| 不依赖 WebView 版本 | minSdk 已提到 24，且 Chrome 84+ 基线可检测 |
| 更“原生”的界面 | 有，但代价是界面/内核全重写 |
| 更新检测 / 分享 / 保存 | 原生也要写，现有桥已经覆盖 |

## 什么时候重新评估

- 有人力专门维护且明确要求原生 UI；或
- WebView 在目标机型上被证实是瓶颈（需要实测数据）；或
- 需要 WebView 做不到的系统能力（后台服务、大文件处理等）。

到那时优先考虑 **C 混合**；全量原生重写代价最高，不建议一步到位。
