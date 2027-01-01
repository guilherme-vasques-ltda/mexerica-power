// Pi itself, at the version its lockfile pins: the bundle Pi publishes and what that bundle loads at
// run time, not the 180 MB of packages it was built from.
import { spawnSync } from 'node:child_process'
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const PI_PACKAGE = '@earendil-works/pi-coding-agent'

const PARTS = [
  'package.json',
  'dist/bundle',
  'dist/modes/interactive/theme',
  'dist/modes/interactive/assets',
  'dist/core/export-html',
]
/** What the bundle imports by name: the loader of our extension, and the image resizer. */
const LOADED = ['jiti', '@silvia-odwyer/photon-node']
/** Every licence Pi's packages may carry; another one stops the build until someone reads it. */
const LICENSES = new Set([
  '0BSD',
  'Apache-2.0',
  'BlueOak-1.0.0',
  'BSD-2-Clause',
  'BSD-3-Clause',
  'ISC',
  'MIT',
])

const shipped = (path) => !/\.(?:map|d\.[cm]?ts)$/u.test(path)

const repository = (dir) => {
  const { repository: from } = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))

  return (from?.url ?? from ?? '').replace(/^git\+|\.git$/gu, '')
}

/** The licence a package carries: its own files, or the section of its readme that holds it. */
function ownText(dir) {
  const files = readdirSync(dir).filter((file) => statSync(join(dir, file)).isFile())
  const read = (file) => readFileSync(join(dir, file), 'utf8').trim()
  const texts = files.filter((file) => /^(?:licen[cs]e|copying|notice)/iu.test(file)).map(read)

  if (texts.length) return texts.join('\n\n')
  const readme = files.find((file) => /^readme/iu.test(file))

  return (
    readme && /\n#* *licen[cs]e\b[^#]*Permission is hereby[^#]*/iu.exec(read(readme))?.[0].trim()
  )
}

/**
 * The licence texts of every package Pi was bundled from, in one file. A package that ships without
 * its text shares it with the others of its repository; Pi's own is the copy the engine keeps.
 */
export function piNotices(modules, lock) {
  const packages = Object.entries(lock.packages)
    .filter(([path]) => path.startsWith('node_modules/') && existsSync(join(modules, '..', path)))
    .map(([path, { version, license }]) => {
      const dir = join(modules, '..', path)
      const name = path.slice(path.lastIndexOf('node_modules/') + 'node_modules/'.length)

      return { name, version, license, text: ownText(dir), from: repository(dir) }
    })
  const pi = packages.find(({ name }) => name === PI_PACKAGE)

  pi.text ??= readFileSync(
    join(dirname(fileURLToPath(import.meta.url)), `engine/licenses/pi-${pi.version}-LICENSE`),
    'utf8',
  ).trim()

  return packages
    .map(({ name, version, license, text, from }) => {
      const shared =
        text ?? packages.find((other) => from && other.from === from && other.text)?.text

      if (!LICENSES.has(license)) throw new Error(`Pi: ${name} is under ${String(license)}`)
      if (!shared) throw new Error(`Pi: ${name} has no licence text`)

      return `${name} ${version} (${license})\n\n${shared}`
    })
    .join(`\n\n${'-'.repeat(72)}\n\n`)
}

/** Starts the staged Pi as the shim does, with our extension: a file the bundle lacks stops the build. */
export function checkPi(adapter) {
  const home = mkdtempSync(join(tmpdir(), 'mexerica-pi-check-'))

  try {
    const { stdout, stderr } = spawnSync(
      process.execPath,
      [
        join(adapter, 'pi/dist/bundle/cli.js'),
        ...['--mode', 'rpc', '--no-themes', '-e', join(adapter, 'mexerica/pi-approvals.mjs')],
      ],
      {
        cwd: home,
        input: '{"id":"1","type":"get_state"}\n',
        encoding: 'utf8',
        timeout: 60_000,
        env: {
          SystemRoot: process.env.SystemRoot,
          HOME: home,
          USERPROFILE: home,
          PI_CODING_AGENT_DIR: join(home, 'agent'),
          PI_OFFLINE: '1',
        },
      },
    )

    if (!/"command":"get_state","success":true/u.test(stdout ?? ''))
      throw new Error(`The staged Pi does not start: ${stderr || stdout || 'no output'}`)
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
}

/** Installs the pinned Pi in `work` and copies what runs into `out`/pi. */
export function stagePi(source, work, out, install) {
  rmSync(work, { recursive: true, force: true })
  mkdirSync(work, { recursive: true })
  for (const file of ['package.json', 'package-lock.json'])
    cpSync(join(source, file), join(work, file))
  install(work)
  const modules = join(work, 'node_modules')
  const target = join(out, 'pi')
  const copy = (from, to) => cpSync(from, to, { recursive: true, filter: shipped })

  for (const part of PARTS) copy(join(modules, PI_PACKAGE, part), join(target, part))
  for (const name of LOADED) copy(join(modules, name), join(target, 'node_modules', name))
  writeFileSync(
    join(target, 'THIRD_PARTY_NOTICES.txt'),
    `${piNotices(modules, JSON.parse(readFileSync(join(work, 'package-lock.json'), 'utf8')))}\n`,
  )
  rmSync(work, { recursive: true, force: true })
}
