import { webview } from '@kit.ArkWeb';

// 构建前运行 node scripts/prepare-harmony.mjs，内置本地页面。
@Entry
@Component
struct Index {
  controller: webview.WebviewController = new webview.WebviewController();

  build() {
    Stack() {
      Web({ src: $rawfile('yejian/index.html'), controller: this.controller })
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
