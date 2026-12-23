# 在手机上使用夜笺

## 直接安装

从 [Releases](https://github.com/099632/yejian/releases/latest) 下载带 android 的 APK。两版都使用包内资源，无需登录夜笺或访问原站。请先看[迁移步骤](../README.md#老用户怎样迁移)。开源首个独立版签名证书的 SHA-256 为 `abaf2e310832df666b86e4b5a7c94fa3bad596203ef344c137b59b3dcf53b4ce`。

## 可选的网页与 PWA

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

[harmony/](../harmony/) 的 ArkWeb 入口使用 `$rawfile('yejian/index.html')`，不需要站点地址。仓库根目录运行以下命令生成包内资源。

```bash
pnpm install --frozen-lockfile
pnpm build
node scripts/prepare-harmony.mjs
```

然后用 DevEco Studio 打开 `harmony/`，配置 SDK、应用标识和自己的签名。资源目录 `entry/src/main/resources/rawfile/yejian/` 由脚本生成。请在设备上验证离线启动、存储、返回导航、文件导入、模型请求和权限。本次提供源工程，未发布 HAP，未验证鸿蒙构建或真机运行。
