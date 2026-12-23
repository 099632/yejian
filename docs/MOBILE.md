# 在手机上使用夜笺

## 网页与 PWA

先按[首页说明](../README.md#自己运行)构建并部署 HTTPS 站点。用手机浏览器打开，在支持的浏览器中选择安装或添加到主屏幕。固定使用同一个入口，换入口前先导出历史对话与设置。模型对话需要联网。

## Android

两个工程均内置各自的网页资源。请使用 Bash、JDK 17、Node.js 24、pnpm 11.25.0、zip，以及 Android SDK Platform 35 和 Build Tools 35.0.0。将 `ANDROID_HOME` 指向自己的 SDK 目录，确保 `javac`、`jar`、`keytool` 可用。

从仓库根目录开始，可任选一组运行。

```bash
# 新版
pnpm install --frozen-lockfile
pnpm build
bash android-apk/build.sh

# 经典版
(cd classic && pnpm install --frozen-lockfile && pnpm build)
bash android-apk/build.sh --classic
```

| 版本 | 应用 ID | 产物目录 |
| --- | --- | --- |
| 新版 | `org.yejian.open` | `android-apk/build/` |
| 经典版 | `org.yejian.openclassic` | `classic/android-apk/build/` |

脚本默认在 `~/.android/yejian-open/` 生成本机调试签名，生成的 APK 后缀为 `-debug.apk`。脚本会调用 `apksigner verify`。调试包供本机验证，不能覆盖原发行包，也不会自动获得原包数据。请保留原应用，在新包内导入备份并核对后再决定是否迁移。

自行发行时，在本机安全环境配置 `YEJIAN_KEYSTORE`（绝对路径）、`YEJIAN_KEY_ALIAS`、`YEJIAN_STORE_PASSWORD`，需要时单独设置 `YEJIAN_KEY_PASSWORD`。请自行保管签名与密码，勿提交到仓库。维护自己的应用 ID、版本号和递增的 `releaseCode`，每次修改网页后重新构建。

建议真机检查冷启动、长会话、文件选择、导入导出、切换后台和断网重启。经典版在部分设备的白屏问题仍待复测。排查时请保留数据，记录是否首次安装、系统和 Android System WebView 版本。

## HarmonyOS

[harmony/](../harmony/) 提供 ArkWeb 工程，加载远端网页。先部署自己的 HTTPS 站点，将 [Index.ets](../harmony/entry/src/main/ets/pages/Index.ets) 中的 `https://example.invalid/` 改为该地址。默认占位地址无法访问。

使用 DevEco Studio 打开 `harmony/`，检查 SDK、应用标识和网络、麦克风权限，配置自己的签名后构建。请在设备上验证返回导航、存储、文件导入和权限。本次源码发布未验证鸿蒙构建或真机运行。
