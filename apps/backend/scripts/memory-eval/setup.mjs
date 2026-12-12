// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Explicit, one-time installation outside the checkout. The worker itself runs offline.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { constants, createWriteStream } from 'node:fs'
import { copyFile, mkdir, readFile, realpath, writeFile } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { pipeline } from 'node:stream/promises'

const revision = '2c4055b12046f11709e9df2c122e59ffbdc2f900'
const repo = 'Xenova/paraphrase-multilingual-MiniLM-L12-v2'
const files = [
  ['config.json', 673, '05b570bff786faa5c4604152aa16f19f77ed6dfc31e47dd0f3dd987078693ac7'],
  [
    'tokenizer_config.json',
    496,
    '3f5961b9ac86288cccdb97f32fb848d6187c78e1603958c53f3ea1f296b7d8a2',
  ],
  [
    'special_tokens_map.json',
    280,
    '06e405a36dfe4b9604f484f6a1e619af1a7f7d09e34a8555eb0b77b66318067f',
  ],
  ['tokenizer.json', 17082913, 'b60b6b43406a48bf3638526314f3d232d97058bc93472ff2de930d43686fa441'],
  [
    'onnx/model_quantized.onnx',
    118308126,
    '66fc00f5f29afcaff34092e1bdd20008ca3918265a82fb9695a551e510cc4ebc',
  ],
]
async function freshDirectory() {
  const input = process.argv[2]

  if (!input || !isAbsolute(input) || process.argv.length !== 3)
    throw new Error('Usage: node setup.mjs /absolute/path/to/new-directory')
  const target = resolve(input)
  const dir = join(await realpath(dirname(target)), basename(target))
  const checkout = await realpath(new URL('../../../../', import.meta.url))
  const offset = relative(checkout, dir)

  if (!isAbsolute(offset) && offset !== '..' && !offset.startsWith('..' + sep))
    throw new Error('Choose a directory outside the repository.')
  await mkdir(dir, { mode: 0o700 })

  return dir
}

async function installRuntime(dir) {
  // The utility is installed outside any workspace. Freeze the complete
  // dependency graph, including platform-specific optional binaries.
  const source = await readFile(new URL('./encoder-lock.json', import.meta.url), 'utf8')
  const lock = JSON.parse(source)
  const root = lock.packages['']

  for (const [file, entry] of Object.entries(lock.packages)) {
    if (
      file &&
      (!entry.resolved?.startsWith('https://registry.npmjs.org/') ||
        !entry.integrity?.startsWith('sha512-'))
    )
      throw new Error('Unpinned package in encoder lock')
  }
  await writeFile(join(dir, 'package.json'), JSON.stringify({ ...root, private: true }), {
    flag: 'wx',
  })
  await writeFile(join(dir, 'package-lock.json'), source, { flag: 'wx' })
  const windows = process.platform === 'win32'
  const npm = windows
    ? [join(dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js')]
    : []

  execFileSync(
    windows ? process.execPath : 'npm',
    [
      ...npm,
      '--prefix',
      dir,
      'ci',
      '--global=false',
      '--workspaces=false',
      '--ignore-scripts',
      '--no-audit',
      '--no-fund',
      '--registry=https://registry.npmjs.org/',
    ],
    { cwd: dir, stdio: 'inherit' },
  )
}

async function download(dir, file, size, expected) {
  const url = `https://huggingface.co/${repo}/resolve/${revision}/${file}`
  const response = await fetch(url, { signal: AbortSignal.timeout(300_000) })

  if (!response.ok || !response.body) throw new Error('Could not download ' + file)
  const hash = createHash('sha256')
  let bytes = 0

  await pipeline(
    response.body,
    async function* verify(source) {
      for await (const chunk of source) {
        bytes += chunk.length
        if (bytes > size) throw new Error('Unexpected size for ' + file)
        hash.update(chunk)
        yield chunk
      }
    },
    createWriteStream(join(dir, 'encoder', file), { flags: 'wx', mode: 0o600 }),
  )
  if (bytes !== size || hash.digest('hex') !== expected)
    throw new Error('Invalid checksum for ' + file)
}

async function setup() {
  if (Number(process.versions.node.split('.')[0]) < 24) throw new Error('Use Node 24 or newer.')
  const dir = await freshDirectory()

  await installRuntime(dir)
  await mkdir(join(dir, 'encoder', 'onnx'), { recursive: true })
  for (const file of files) await download(dir, ...file)
  const worker = join(dir, 'worker.mjs')

  await copyFile(new URL('./worker.mjs', import.meta.url), worker, constants.COPYFILE_EXCL)
  const warmed = execFileSync(
    process.execPath,
    ['--permission', '--allow-addons', '--allow-fs-read=' + dir, worker],
    {
      cwd: dir,
      env: {},
      timeout: 60_000,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    },
  )

  if (warmed.trim() !== '{"ready":true}') throw new Error('Worker failed its startup check.')
  await writeFile(join(dir, 'node-path.txt'), process.execPath + '\n', { flag: 'wx', mode: 0o600 })
  console.log('Offline encoder ready at ' + dir)
}

setup().catch((error) => {
  console.error(error.message)
  process.exitCode = 1
})
