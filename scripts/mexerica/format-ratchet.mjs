// Fails when a range leaves a file unformatted that was formatted at the merge
// base, or adds an unformatted file. A file already unformatted there only warns.
// Usage: node format-ratchet.mjs <policy-root> <repo> <base-rev> <head-rev>

import { execFileSync } from 'node:child_process'
import { realpathSync } from 'node:fs'
import { createRequire } from 'node:module'
import { isAbsolute, join, relative, sep } from 'node:path'
import { pathToFileURL } from 'node:url'

process.on('uncaughtException', (error) => {
  console.error(error)
  process.exit(2)
})

const [policyArgument, repoArgument, baseRevision, headRevision] = process.argv.slice(2)

if (!headRevision || process.argv.length !== 6) {
  console.error('usage: format-ratchet.mjs <policy-root> <repo> <base-rev> <head-rev>')
  process.exit(2)
}
const policyRoot = realpathSync(policyArgument)
const repo = realpathSync(repoArgument)
const contains = (parent, child) => {
  const path = relative(parent, child)

  return path === '' || (path !== '..' && !path.startsWith(`..${sep}`) && !isAbsolute(path))
}

// Prettier looks for config, editorconfig and plugins in every folder above a
// file. If one tree sat inside the other, that search could reach the files
// being judged, so the two trees must be apart.
if (contains(policyRoot, repo) || contains(repo, policyRoot)) {
  console.error('format-ratchet.mjs: the policy root and the repo must be separate trees')
  process.exit(2)
}

// Prettier, its config, its ignore files and its plugins all come from the policy
// root. Contents come from Git objects in the repo and are never written to disk.
const prettierEntry = createRequire(join(policyRoot, 'package.json')).resolve('prettier')
const prettierModule = await import(pathToFileURL(prettierEntry).href)
const prettier = prettierModule.default ?? prettierModule
const ignorePath = [join(policyRoot, '.gitignore'), join(policyRoot, '.prettierignore')]

const git = (args) => execFileSync('git', ['-C', repo, ...args], { maxBuffer: 1 << 30 })
const property = (value) =>
  value
    .replaceAll('%', '%25')
    .replaceAll('\r', '%0D')
    .replaceAll('\n', '%0A')
    .replaceAll(':', '%3A')
    .replaceAll(',', '%2C')
const data = (value) => value.replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A')
const annotate = (level, path, message) =>
  console.log(`::${level} file=${property(path)}::${data(message)}`)

const head = git(['rev-parse', '--verify', `${headRevision}^{commit}`])
  .toString()
  .trim()
const base = git(['merge-base', baseRevision, head]).toString().trim()
const fields = git(['diff', '-z', '--raw', '--no-renames', '--no-abbrev', base, head])
  .toString('utf8')
  .split('\0')
const zero = /^0+$/

async function verdict(path, blob) {
  if (zero.test(blob)) return 'absent'
  const virtualPath = join(policyRoot, path)
  const info = await prettier.getFileInfo(virtualPath, { ignorePath })

  if (info.ignored || !info.inferredParser) return 'skipped'
  const options = await prettier.resolveConfig(virtualPath, { editorconfig: true })
  const source = git(['cat-file', 'blob', blob]).toString('utf8')

  try {
    return (await prettier.check(source, { ...options, filepath: virtualPath }))
      ? 'formatted'
      : 'unformatted'
  } catch (error) {
    return `error: ${error instanceof Error ? error.message.split('\n')[0] : String(error)}`
  }
}

let checked = 0
let inherited = 0
let failures = 0

for (let index = 0; index + 1 < fields.length; index += 2) {
  const [oldMode, newMode, oldBlob, newBlob] = fields[index].slice(1).split(' ')
  const path = fields[index + 1]

  if (newMode !== '100644' && newMode !== '100755') continue
  const now = await verdict(path, newBlob)

  if (now === 'absent' || now === 'skipped') continue
  checked += 1
  if (now === 'formatted') continue
  if (now.startsWith('error')) {
    annotate('error', path, `Prettier could not parse this file (${now.slice(7)})`)
    failures += 1
    continue
  }
  const before =
    oldMode === '100644' || oldMode === '100755' ? await verdict(path, oldBlob) : 'absent'

  if (before === 'unformatted' || before.startsWith('error')) {
    annotate('warning', path, 'already unformatted on the base; not caused by this change')
    inherited += 1
  } else {
    annotate('error', path, 'not formatted (run: bun run format -- <this file>)')
    failures += 1
  }
}

if (failures > 0) {
  console.error(`${failures} file(s) need formatting.`)
  process.exit(1)
}
console.log(
  `No new formatting issues in ${checked} file(s); ${inherited} were already unformatted on the base.`,
)
