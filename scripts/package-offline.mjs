// Run in a clean checkout after frozen installs in both projects.
// Keep the two archives separate and bundle redistribution notices in each app.
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { zipSync } from 'fflate'

const root = resolve(import.meta.dirname, '..')
const out = resolve(root, 'offline-release')
mkdirSync(out, { recursive: true })

function notices(dir) {
  const report = JSON.parse(execFileSync('pnpm', ['licenses', 'list', '--prod', '--json'], {
    cwd: dir, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024,
  }))
  const packages = Object.values(report).flat()
  const texts = new Map()
  for (const pkg of packages) {
    for (const path of pkg.paths) {
      const files = readdirSync(path, { withFileTypes: true })
        .filter((f) => f.isFile() && /^(licen[sc]e|copying|notice)([.-]|$)/i.test(f.name))
      let content = files.map((file) => readFileSync(resolve(path, file.name), 'utf8').trim()).join('\n\n')
      // The small micromark subpackages share the monorepo's MIT notice.
      if (!content && pkg.name.startsWith('micromark-') && pkg.license === 'MIT') {
        const parent = packages.find((p) => p.name === 'micromark')
        content = readFileSync(resolve(parent.paths[0], 'license'), 'utf8').trim()
      }
      if (!content) throw Error('Missing license for ' + pkg.name)
      const entries = texts.get(content) ?? new Set()
      entries.add(pkg.name + ' ' + pkg.versions.join(', '))
      texts.set(content, entries)
    }
  }
  return [...texts].map(([text, names]) => [...names].sort().join('\n') + '\n\n' + text)
    .join('\n\n----------------------------------------\n\n')
}

for (const [folder, name] of [['.', 'yejian'], ['classic', 'yejian-classic']]) {
  const dir = resolve(root, folder)
  execFileSync('pnpm', ['build'], { cwd: dir, stdio: 'inherit' })
  const dist = resolve(dir, 'dist')
  writeFileSync(resolve(dist, 'THIRD-PARTY-LICENSES.txt'), notices(dir))
  const release = JSON.parse(readFileSync(resolve(dist, 'version.json'), 'utf8'))
  const files = {}
  function collect(prefix = '') {
    for (const entry of readdirSync(resolve(dist, prefix), { withFileTypes: true })) {
      const path = prefix + entry.name
      if (entry.isDirectory()) collect(path + '/')
      else if (entry.isFile()) files[name + '/' + path] = readFileSync(resolve(dist, path))
      else throw Error('Unexpected file ' + path)
    }
  }
  collect()
  if (!files[name + '/index.html'] || !files[name + '/LICENSE']) throw Error('Incomplete build')
  files[name + '/README.txt'] = readFileSync(resolve(root, 'docs/OFFLINE.txt'))
  writeFileSync(resolve(out, name + '-' + release.version + '-desktop.zip'), zipSync(files, { level: 6 }))
}
