# TheLogi

[English Version](./README.en.md)

---

一、本仓库是用于存放本人正在研究与开发的软件“逻辑与你”的Github仓库；  
二、项目目前处于Alpha版本立项与理论路径研究阶段；  
三、项目的版本分为：Alpha、Beta v1、Beta v2、Release（Community Edition）。  
各个版本的作用为：
* Alpha - 技术路径验证与内核开发
* Beta v1 - 交互及其他功能分区验证
* Beta v2 - 将完成了分区验证的功能，整合为一个可用的整体
* Release（Community Edition）- 正式发行

---

## 关于 Alpha 阶段这些产物：代号与作者

Alpha 阶段的 Android 测试应用，内部代号为「链检 ChainCheck」。

**「链检 ChainCheck」只是 Alpha 测试版本的临时代号，不是本软件的正式名称**——正式名称与发行版名称另行确定。

### 这个 Alpha 测试版由 AI 参与实现

它的代码、判定内核、界面与文档，由 AI 编程助手（一个运行在 DeepSeek Harness 上的 AI agent）完成；需求方向、设计取舍与每次验收由本人决定。

为什么仍然可以试用：

- 判定不经过 AI。AI 只能提出疑似问题，且最高只算 2 级；1 级硬矛盾只由本地内核规则给出。
- AI 说「不是问题」不会删除冲突，只会降低可信度，最终由使用者拍板。
- 每处冲突必须能在原文中定位到两处引文，定位不到的整条丢弃。

已知局限：

- 抽取质量只在小规模语料上验证，尚未在真正的长篇文本上检验；
- 只做局部窗口判定，不做全文推理与指代消解。

Alpha 测试包发布在 [Releases](https://github.com/Reqeekouton/TheLogi/releases) 页面，仓库内不存放安装包。
