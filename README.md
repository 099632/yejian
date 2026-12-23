<p align="center">
  <img src="public/icon-192.png" width="84" height="84" alt="夜笺图标">
</p>
<h1 align="center">夜笺 · YeJian</h1>
<p align="center"><strong>把旧对话带走，用自己的 API Key 接着聊。</strong></p>
<p align="center">
  <a href="https://yejian.bluezyh00.com/">打开夜笺</a> ·
  <a href="https://yejian-classic.bluezyh00.com/">经典版</a> ·
  <a href="#自己运行">自己运行</a> ·
  <a href="docs/MOBILE.md">手机端构建</a> ·
  <a href="LICENSE">MIT</a>
</p>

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

## 选一个适合你的版本

| 入口 | 适合做什么 | 源码 |
| --- | --- | --- |
| [夜笺](https://yejian.bluezyh00.com/) | 对戏、角色卡、世界书、长期记忆，也可以探索世界和分章写作 | [主工程](src/) |
| [夜笺经典版](https://yejian-classic.bluezyh00.com/) | 沿用熟悉的对戏界面，导入旧对话、管理人设和记忆 | [经典版工程](classic/) |

新版默认打开「对戏」。想体验「漫游」和「执笔」，在「设置 → 关于」连续点底部版本号 5 次。可以从[示例世界](public/worlds/)或[示例角色卡](public/cards/)开始。

公开源码基于新版 1.5.30 和经典版 0.21.84 整理。线上入口和旧安装包可能与源码不同。新版默认允许短回复自然结束，主动指定篇幅时仍可能自动补写。经典版部分 Android 设备的启动白屏仍待真机复核，遇到时请先保留应用数据。详见[新版记录](CHANGELOG.md)和[经典版记录](classic/CHANGELOG.md)。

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

构建后，将当前工程的 `dist/` 内容放在独立 HTTPS 站点的根目录。新版和经典版请用不同域名或子域名，避免本地数据和 Service Worker 互相影响。确保首页、`sw.js` 和 `version.json` 可以及时更新。浏览器直连的模型接口需要允许来自该站点的跨域请求。

- [Android 和 HarmonyOS](docs/MOBILE.md) · Android 可打包本地网页，HarmonyOS 示例加载自建站点。
- [参与开发](CONTRIBUTING.md) · React、TypeScript、Zustand、IndexedDB 和 Rspack。
- [报告问题](https://github.com/099632/yejian/issues/new/choose) · 请用虚构内容复现，勿公开真实对话、诊断原件或 Key。

## 致谢与许可

夜笺是基于 [DeepSeek chat-demo](https://github.com/deepseek-ai/chat-demo) 开发的独立社区项目，与 DeepSeek 官方无隶属关系。感谢上游作者和每一位反馈导入、记忆、手机兼容问题的用户。

源码采用 [MIT 许可证](LICENSE)，保留上游版权声明。依赖和外部内容见[第三方说明](THIRD_PARTY_NOTICES.md)。
