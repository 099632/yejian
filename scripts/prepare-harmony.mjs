// Bundle the same web resources as the Android client. No remote URL is needed.
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import { resolve } from 'node:path'
const root = resolve(import.meta.dirname, '..')
const source = resolve(root, 'dist')
const target = resolve(root, 'harmony/entry/src/main/resources/rawfile/yejian')
const pkg = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'))
if (!existsSync(resolve(source, 'index.html')) ||
    JSON.parse(readFileSync(resolve(source, 'version.json'), 'utf8')).version !== pkg.version) {
  throw Error('Run pnpm build in the main project first')
}
if (existsSync(target) && !existsSync(resolve(target, 'version.json'))) {
  throw Error('Unexpected files in rawfile/yejian. Move them before preparing assets.')
}
rmSync(target, { recursive: true, force: true })
mkdirSync(target, { recursive: true })
cpSync(source, target, { recursive: true })
