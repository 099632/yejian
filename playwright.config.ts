import { defineConfig } from '@playwright/test'

/**
 * E2E：用本机系统的 Chrome（channel: 'chrome'），不额外下载 Chromium。
 * 先构建 dist，再起一个静态服务器跑测试。
 */
export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  // 本机用 python 静态服务器，并发太高时首屏会超过 index.html 的启动兜底时间
  workers: 3,
  fullyParallel: true,
  retries: 0,
  reporter: 'list',
  use: {
    baseURL: 'http://127.0.0.1:4173',
    channel: 'chrome',
    headless: true,
    viewport: { width: 390, height: 844 },
    locale: 'zh-CN',
  },
  webServer: {
    command: 'python3 -m http.server 4173 --bind 127.0.0.1 -d dist',
    port: 4173,
    reuseExistingServer: true,
    timeout: 30_000,
  },
})
