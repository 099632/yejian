import { webview } from '@kit.ArkWeb';

/**
 * 夜笺 · 鸿蒙套壳
 * 薄壳 + ArkWeb 加载线上网页：网页更新后打开即新版，不用重发 HAP。
 * 将 home 改为自己的 HTTPS 部署地址。请单独备份设备上的记录。
 */
@Entry
@Component
struct Index {
  controller: webview.WebviewController = new webview.WebviewController();
  private readonly home: string = 'https://example.invalid/';

  build() {
    Stack() {
      Web({ src: this.home, controller: this.controller })
        .javaScriptAccess(true)
        .domStorageAccess(true)
        .databaseAccess(true)
        .fileAccess(false)
        .zoomAccess(false)
        .onPageEnd(() => {
          // 页面加载完成
        })
    }
    .width('100%')
    .height('100%')
  }

  onBackPress(): boolean {
    if (this.controller.accessBackward()) {
      this.controller.backward();
      return true;
    }
    return false;
  }
}
