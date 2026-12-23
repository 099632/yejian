<p align="center">
  <img src="public/icon-192.png" width="84" height="84" alt="夜笺图标">
</p>
<h1 align="center">夜笺 · YeJian</h1>
<p align="center"><strong>把旧对话带走，用自己的 API Key 接着聊。</strong></p>
<p align="center">
  <a href="https://github.com/099632/yejian/releases/latest">下载独立版</a> ·
  <a href="#老用户怎样迁移">老用户怎样迁移</a> ·
  <a href="#自己运行">自行构建</a> ·
  <a href="docs/MOBILE.md">手机端构建</a> ·
  <a href="LICENSE">MIT</a>
</p>

## 下载就能用

**不用搭服务器，也不用编译。** 页面、字体和示例都在包里。夜笺原站关闭后，独立版仍能启动、阅读本机记录和备份。生成回复需要连接你选择的模型服务。

| 选择 | Android 手机 | Windows / macOS / Linux |
| --- | --- | --- |
| 新版 · 对戏、漫游、分章写作 | [下载 APK · 1.5.31](https://github.com/099632/yejian/releases/download/standalone-2026.12.23/yejian-1.5.31-android.apk) | [下载电脑 ZIP · 1.5.31](https://github.com/099632/yejian/releases/download/standalone-2026.12.23/yejian-1.5.31-desktop.zip) |
| 经典版 · 熟悉的对戏界面 | [下载 APK · 0.21.85](https://github.com/099632/yejian/releases/download/standalone-2026.12.23/yejian-classic-0.21.85-android.apk) | [下载电脑 ZIP · 0.21.85](https://github.com/099632/yejian/releases/download/standalone-2026.12.23/yejian-classic-0.21.85-desktop.zip) |

- **Android**　安装 APK，找到带「开源」字样的新图标。使用独立包名，可与原发行版共存。首次启动即可断网打开。
- **电脑**　完整解压，双击文件夹里的 `index.html`，建议使用新版 Chrome 或 Edge。请保留整个文件夹，用固定的浏览器配置打开。浏览器可能限制本地文件存储或跨域请求，请先做小规模导入和测试。
- **更新**　到 [Releases](https://github.com/099632/yejian/releases) 手动下载。可用 [SHA256SUMS.txt](https://github.com/099632/yejian/releases/download/standalone-2026.12.23/SHA256SUMS.txt) 核对文件。GitHub 自动生成的 Source code 包供开发者使用。

## 老用户怎样迁移

**请在原站关闭前完成备份。先不要卸载旧 App、清理浏览器或删除原来的主屏幕入口。** 旧网址、浏览器和安装包的存储相互独立，换入口不会自动带过来。

1. 回到当初使用的入口，打开设置，分别导出「所有历史对话」和「设置」，将文件保存到应用外。新版的写作项目、漫游世界与存档等请另外导出可用内容，保留原始素材。
2. 打开对应版本的独立版，先导入设置，再在「数据管理」导入历史 ZIP。重新填写 API Key。不要把备份包、设置或 Key 发到公开 Issue。
3. 对照原入口核对重要会话、附件、角色和记忆，再试一次导出。确认新备份可用前请一直保留原件。旧版白屏时请保留数据，独立版无法直接读取另一个 App 的私有存储。

## 为什么做夜笺

夜笺最早是为那些在 DeepSeek 聊到一半、碰到额度限制的人做的。

有时，最舍不得的是聊了几个月才有的默契，或者一起写了几十章、还差一个结尾的故事。换一个聊天窗口很容易，把这些细节重新讲一遍却很难。

做夜笺，是想让大家能把对话留在自己手里。现在把代码也开放出来。你可以继续用喜欢的 App，也可以把记录导出来，选一个自己愿意付费的 API，接着上次停下的地方聊。想改一改夜笺的人，也可以从这里开始。

![夜笺深色界面，开启漫游和执笔后的输入示例](docs/home.png)

## 第一次用夜笺

**夜笺客户端免费，无需注册夜笺账号。** 调用模型要使用自己的 API Key，费用和额度由服务商决定。夜笺不会增加 DeepSeek App 的额度。使用前请先查看 [DeepSeek API 计费说明](https://api-docs.deepseek.com/zh-cn/quick_start/pricing/) 或所选服务商的价格。

1. **先试一句。** 打开夜笺，在「设置 → 通用 → API 与供应商」添加站点，填入自己的 Key。使用 DeepSeek 时可在 [开放平台](https://platform.deepseek.com/api_keys) 创建。先用短消息确认能收到回复。
2. **把旧对话带过来。** 在「设置 → 数据管理 → 导入历史对话」选择 DeepSeek 导出的原始 ZIP，保留压缩包，无需解压。第一次先选一段，文件很大时可先关闭图片导入。
3. **接着聊。** 打开导入的会话，按需绑定角色卡。可以用「记住这条」保留称呼和约定，或者从一条消息分出 IF 线，试试另一种结局。导入本身在本机完成，选择生成前情、整理记忆等功能会调用模型并可能产生费用。
4. **留一份备份。** 换设备、换域名、卸载或清除数据前，分别导出历史对话和设置。用新入口导入后先核对内容，再处理原件。请把备份当作私人资料保管。

> **本地保存与联网请求**　对话主要保存在当前浏览器或设备里。网页、PWA、独立安装包和不同域名之间不会自动同步。发送消息时，所选服务商会收到请求所需的上下文，可能包括角色设定、记忆和附件。请只在信任的网页和接口上使用密钥。详见[隐私与安全](SECURITY.md)。

## 版本与源码

[新版源码](src/) 与 [经典版源码](classic/) 各自构建。两版均支持旧对话导入、角色卡、世界书和记忆管理。

新版默认打开「对戏」。想体验「漫游」和「执笔」，在「设置 → 关于」连续点底部版本号 5 次。可以从[示例世界](public/worlds/)或[示例角色卡](public/cards/)开始。

本次独立版为 1.5.31 和 0.21.85。新版默认允许短回复自然结束，主动指定篇幅时仍可能自动补写。经典版部分 Android 设备的启动白屏仍待真机复核，遇到时请先保留应用数据。详见[新版记录](CHANGELOG.md)和[经典版记录](classic/CHANGELOG.md)。

## 自己运行

开发环境使用 Node.js 24 和 pnpm 11.25.0。启动界面无需把密钥写进代码或环境文件。

```bash
git clone https://github.com/099632/yejian.git
cd yejian
pnpm install --frozen-lockfile
pnpm dev
```

打开 [localhost:8090](http://localhost:8090)。经典版在 [classic/](classic/README.md) 目录独立安装和启动，默认使用 8091 端口。

```bash
pnpm type
pnpm lint
pnpm test
pnpm build
```

安装两版依赖后，从仓库根目录运行 `node scripts/package-offline.mjs`，得到 `offline-release/` 中的电脑包和两版带依赖许可的 `dist/`。解压后直接打开即可。

如需自行托管网页，可将当前工程的 `dist/` 内容放在独立 HTTPS 站点的根目录。新版和经典版请用不同域名或子域名，避免本地数据和 Service Worker 互相影响。确保首页、`sw.js` 和 `version.json` 可以及时更新。浏览器直连的模型接口需要允许来自该站点的跨域请求。

- [Android 和 HarmonyOS](docs/MOBILE.md) · 两种工程均读取包内网页，鸿蒙工程尚未构建验证。
- [参与开发](CONTRIBUTING.md) · React、TypeScript、Zustand、IndexedDB 和 Rspack。
- [报告问题](https://github.com/099632/yejian/issues/new/choose) · 请用虚构内容复现，勿公开真实对话、诊断原件或 Key。

## 致谢与许可

夜笺是基于 [DeepSeek chat-demo](https://github.com/deepseek-ai/chat-demo) 开发的独立社区项目，与 DeepSeek 官方无隶属关系。感谢上游作者和每一位反馈导入、记忆、手机兼容问题的用户。

源码采用 [MIT 许可证](LICENSE)，保留上游版权声明。依赖和外部内容见[第三方说明](THIRD_PARTY_NOTICES.md)。
