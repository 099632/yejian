# 夜笺经典版

保留独立的对戏界面、角色卡、世界书和记忆整理。可以[下载独立版](https://github.com/099632/yejian/releases/latest)或查看[迁移与备份说明](../README.md#老用户怎样迁移)。

使用 Node.js 24 和 pnpm 11.25.0，从仓库根目录运行以下命令。

```bash
cd classic
pnpm install --frozen-lockfile
pnpm dev
```

浏览器打开 [localhost:8091](http://localhost:8091)。在本目录运行 `pnpm type`、`pnpm lint`、`pnpm test` 和 `pnpm build`。静态文件输出至 `classic/dist/`，请与新版分开部署。

[Android 构建](../docs/MOBILE.md)需要保留整个仓库。经典版启动脚本复用根目录的构建工具。遇到白屏先保留原应用和数据，记录设备、系统、WebView 版本和启动过程。请勿公开个人备份。

[更新记录](CHANGELOG.md) · [许可证](LICENSE) · [参与贡献](../CONTRIBUTING.md)
