import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')
const pkg = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'))
const log = readFileSync(resolve(root, 'CHANGELOG.md'), 'utf8')
const notes = (log.split(/^## /m)[1] ?? '')
  .split('\n')
  .filter((line) => line.startsWith('- '))
  .map((line) => line.slice(2))
const release = {
  version: pkg.version,
  versionCode: pkg.releaseCode,
  releaseDate: new Date().toISOString().slice(0, 10),
  notes,
  downloadUrl: '/',
}
writeFileSync(resolve(root, 'public/version.json'), JSON.stringify(release, null, 2) + '\n')
writeFileSync(resolve(root, 'public/build.json'), JSON.stringify({ versionCode: pkg.releaseCode }) + '\n')
