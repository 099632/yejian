import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig } from '@rspack/cli'
import { rspack, type Configuration } from '@rspack/core'

const dev = process.env.NODE_ENV !== 'production'

// CSS 保持现代目标：老内核只是忽略不支持的样式（不会白屏），现代用户零视觉回归。
// JS 单独降到 chrome 64：让 SWC 把 ?. / ?? / async 等语法转译下去，老旧 WebView 才解析得了。
const cssTargets = ['chrome >= 105', 'edge >= 105', 'safari >= 16', 'firefox >= 110']
const jsTargets = ['chrome >= 64', 'edge >= 79', 'safari >= 12', 'firefox >= 67']
const root = path.dirname(fileURLToPath(import.meta.url))
const pkg = JSON.parse(
  readFileSync(new URL('./package.json', import.meta.url), 'utf8')
) as { version: string; releaseCode?: number }
const { version } = pkg
const releaseCode =
  typeof pkg.releaseCode === 'number' && Number.isSafeInteger(pkg.releaseCode)
    ? pkg.releaseCode
    : (() => {
        const [major = 0, minor = 0, patch = 0] = version.split('.').map(Number)
        return major * 10000 + minor * 100 + patch
      })()

const cssLoader = {
  loader: 'builtin:lightningcss-loader',
  options: { targets: cssTargets },
}

type ConfigOptions = {
  /** 公开 API 的地址，注入为 __API_ORIGIN__ */
  apiOrigin?: string
  /** 开发服务器配置，支持本地接口代理 */
  devServer?: Configuration['devServer']
}

/** 创建构建配置，支持自定义 API 地址和开发服务器选项 */
export const createConfig = ({
  apiOrigin = 'https://api.deepseek.com',
  devServer,
}: ConfigOptions = {}): Configuration => ({
  mode: dev ? 'development' : 'production',
  entry: './src/main.tsx',
  output: {
    path: path.resolve(root, 'dist'),
    // 运行时按当前脚本地址推导资源路径，file:// 下异步 chunk、字体都按相对位置加载
    publicPath: 'auto',
    filename: 'static/js/[name].[contenthash:8].js',
    chunkFilename: 'static/js/async/[name].[contenthash:8].js',
    cssFilename: 'static/css/[name].[contenthash:8].css',
    cssChunkFilename: 'static/css/async/[name].[contenthash:8].css',
    assetModuleFilename: 'static/media/[name].[contenthash:8][ext]',
    clean: true,
  },
  devtool: dev ? 'cheap-module-source-map' : false,
  // 开发模式预编译异步模块，保持首次加载代码高亮和公式时的页面状态
  lazyCompilation: false,
  resolve: {
    extensions: ['.tsx', '.ts', '.js'],
    // 将 .js 导入路径解析到同名 .ts、.tsx 或 .js 文件
    extensionAlias: { '.js': ['.ts', '.tsx', '.js'] },
  },
  module: {
    // CSS Modules 使用默认导出：`import styles from './x.module.css'`
    parser: { 'css/module': { namedExports: false } },
    generator: { 'css/module': { localIdentName: '[local]-[hash:6]' } },
    rules: [
      { test: /\.module\.css$/, type: 'css/module', use: [cssLoader] },
      { test: /\.css$/, exclude: /\.module\.css$/, type: 'css', use: [cssLoader] },
      {
        test: /\.(j|t)sx?$/,
        exclude: /[\\/]node_modules[\\/]/,
        loader: 'builtin:swc-loader',
        options: {
          jsc: {
            parser: { syntax: 'typescript', tsx: true },
            transform: { react: { runtime: 'automatic', development: dev } },
            externalHelpers: true,
          },
          env: { targets: jsTargets },
        },
        type: 'javascript/auto',
      },
      {
        // 依赖包（mermaid/katex/prismjs 等懒加载 chunk）同样要降语法，
        // 否则老 WebView 一加载这些 chunk 就解析失败白屏。只做 JS 语法降级，不跑 TS/JSX。
        test: /\.m?js$/,
        include: /[\\/]node_modules[\\/]/,
        loader: 'builtin:swc-loader',
        options: {
          jsc: { externalHelpers: true },
          env: { targets: jsTargets },
          detectSyntax: 'auto',
          isModule: 'unknown',
        },
        type: 'javascript/auto',
      },
      { test: /\.(woff2?|ttf)$/, type: 'asset/resource' },
    ],
  },
  plugins: [
    // 经典 defer 脚本支持 file:// 页面的资源加载
    new rspack.HtmlRspackPlugin({
      template: './src/index.html',
      scriptLoading: 'defer',
      meta: { 'application-version': version, 'application-version-code': String(releaseCode) },
    }),
    new rspack.DefinePlugin({ __API_ORIGIN__: JSON.stringify(apiOrigin) }),
    new rspack.ProvidePlugin({
      localStorage: [path.resolve(root, 'src/app/browserStorage.ts'), 'browserStorage'],
    }),
    new rspack.CopyRspackPlugin({
      patterns: [
        { from: path.resolve(root, 'LICENSE'), to: 'LICENSE', toType: 'file' },
        { from: path.resolve(root, 'public'), to: '.', noErrorOnMissing: true },
      ],
    }),
  ],
  performance: { hints: false },
  devServer: { port: 8090, ...devServer },
})

// eslint-disable-next-line import/no-default-export
export default defineConfig(createConfig())
