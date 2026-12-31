// The only way the video editing skill runs ffmpeg-skill (https://github.com/kajisho5/ffmpeg-skill, MIT).
// It keeps to one version, checked by its hash; lets that program read and write only the folder the
// person named and this skill's own cache; and never lets it replace a file.
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { homedir } from 'node:os'
import { delimiter, dirname, join, resolve, sep } from 'node:path'
import { brotliDecompressSync, gunzipSync } from 'node:zlib'

const VERSION = '5.6.11'
const PACKAGE = {
  url: `https://registry.npmjs.org/ffmpeg-skill/-/ffmpeg-skill-${VERSION}.tgz`,
  hash: 'sha512-xkAwtD60bUhSjsbvKB50wVPoCaoOkwdugsWUzwhvOW5+V2/extn6NvNp4zfuXFsNSGwx43vVQ1UyEtKDm852fQ==',
}
// OpenAI's Whisper small, converted by Xenova; both publish it under Apache 2.0.
const SPEECH =
  'https://huggingface.co/Xenova/whisper-small/resolve/2d67713f236afa48a18992566e7647f6ca848e13/'
const SPEECH_FILES = {
  'config.json': '5a6429d21d7a3379dd0861b74510f9f7076f32b563bffc9fcb072482d55ab3be',
  'generation_config.json': '0b7407a4e53a677f826e03c75d409e6f830663932bf43dda3b08c5efa2223279',
  'vocab.json': '50d6a919f0a0601d56a04eb583c780d18553aa388254ba3158eb6a00f13e2c1a',
  'onnx/encoder_model_quantized.onnx':
    '969f5ac12974340386bf7a02ea6626003e5e2dee396ffc6ab0eec282bf55ba06',
  'onnx/decoder_model_merged_quantized.onnx':
    'fcfc6100dc7339e7507e10f8b274350be7c4f8d8b575f0293f94cc0e156d6d24',
}
// What edits or measures a file. Left out: what installs, opens a server or runs other programs.
const COMMANDS = new Set(
  (
    'edit make look check probe caption audio background broll color crop cropdetect cut deinterlace ' +
    'denoise export fit freeze graphics grid insert join loop loudness metadata multicam overlay pad ' +
    'redact reverse scenes silence speedramp stabilize straighten sync waveform'
  ).split(' '),
)
const windows = process.platform === 'win32'

function stop(message) {
  console.error(`error: ${message}`)
  process.exit(1)
}

function ownFolder() {
  const base = windows
    ? process.env.LOCALAPPDATA || join(homedir(), 'AppData', 'Local')
    : process.platform === 'darwin'
      ? join(homedir(), 'Library', 'Caches')
      : process.env.XDG_CACHE_HOME || join(homedir(), '.cache')

  return join(base, 'mexerica-video')
}

const own = ownFolder()
const program = join(own, 'program', VERSION, windows ? 'ffmpeg-skill.exe' : 'ffmpeg-skill')
const models = join(own, 'models')
const speech = join(models, 'whisper-small')

/** Whole or not at all, also when two runs start at once. */
function save(file, bytes, mode) {
  const part = `${file}.${process.pid}`

  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(part, bytes, { mode })
  renameSync(part, file)
}

async function download(url, kind, expected) {
  const response = await fetch(url).catch((error) =>
    stop(`no answer from ${url}: ${error.message}`),
  )

  if (!response.ok) stop(`${url} answered ${response.status}`)
  const bytes = Buffer.from(await response.arrayBuffer())
  const [algorithm, encoding] = kind
  const found = createHash(algorithm).update(bytes).digest(encoding)

  if (found !== expected) stop(`${url} is not the file that was reviewed; nothing was installed`)

  return bytes
}

/** One file of an npm package, from its tar. */
function entry(tar, name) {
  for (let at = 0; at + 512 <= tar.length;) {
    const field = (from, length) =>
      tar.toString('utf8', at + from, at + from + length).split('\0', 1)[0]
    const size = Number.parseInt(field(124, 12), 8) || 0

    if (field(0, 100) === name) return tar.subarray(at + 512, at + 512 + size)
    at += 512 + Math.ceil(size / 512) * 512
  }

  return stop(`there is no ffmpeg-skill for this computer (${process.platform}-${process.arch})`)
}

async function installProgram() {
  if (existsSync(program)) return
  console.error('Downloading the video editor once (42 MB)…')
  const [algorithm, hash] = [PACKAGE.hash.slice(0, 6), PACKAGE.hash.slice(7)]
  const tar = gunzipSync(await download(PACKAGE.url, [algorithm, 'base64'], hash))
  const system = `${process.platform}-${windows ? 'x64' : process.arch}`

  save(program, brotliDecompressSync(entry(tar, `package/programs/${system}.br`)), 0o755)
}

async function installSpeech() {
  console.error('Downloading the speech model once (250 MB)…')
  for (const [name, hash] of Object.entries(SPEECH_FILES)) {
    const file = join(speech, name.split('/').at(-1))

    if (existsSync(file) && createHash('sha256').update(readFileSync(file)).digest('hex') === hash)
      continue
    save(file, await download(SPEECH + name, ['sha256', 'hex'], hash))
  }
}

/** Apps opened from the desktop often miss the folders where package managers put FFmpeg. */
function searchPath() {
  const local = process.env.LOCALAPPDATA

  return [
    process.env.PATH ?? process.env.Path,
    ...(windows
      ? [local && join(local, 'Microsoft', 'WinGet', 'Links')]
      : ['/opt/homebrew/bin', '/usr/local/bin']),
  ]
    .filter(Boolean)
    .join(delimiter)
}

function environment(folder) {
  const env = {}

  // Nothing else the Agent holds, such as a key, reaches the program.
  for (const name of [
    'HOME',
    'USERPROFILE',
    'LOCALAPPDATA',
    'SystemRoot',
    'PATHEXT',
    'LANG',
    'LC_ALL',
  ])
    if (process.env[name]) env[name] = process.env[name]
  const temporary = join(own, 'tmp')

  mkdirSync(temporary, { recursive: true })

  return {
    ...env,
    PATH: searchPath(),
    TMPDIR: temporary,
    TEMP: temporary,
    TMP: temporary,
    FFMPEG_SKILL_ROOTS: [folder, join(own, 'cache'), temporary].join(delimiter),
    FFMPEG_SKILL_CACHE: join(own, 'cache'),
    FFMPEG_SKILL_MODELS: models,
  }
}

function videosFolder(given) {
  if (!given) stop('say which folder the videos are in: --folder "/path/to/videos"')
  if (!existsSync(given) || !statSync(given).isDirectory()) stop(`${given} is not a folder`)
  const folder = realpathSync.native(resolve(given))
  const under = (inner, outer) =>
    `${inner}${sep}`.startsWith(outer.endsWith(sep) ? outer : `${outer}${sep}`)

  if (under(realpathSync.native(homedir()), folder))
    stop(`${folder} holds more than videos; put them in a folder of their own and name that one`)

  return folder
}

function hasFfmpeg() {
  const run = (name) =>
    spawnSync(name, ['-version'], { env: { ...process.env, PATH: searchPath() }, stdio: 'ignore' })

  return ['ffmpeg', 'ffprobe'].every((name) => run(name).status === 0)
}

const [first, ...rest] = process.argv.slice(2)

if (first === 'status') {
  console.log(
    JSON.stringify({
      version: VERSION,
      ffmpeg: hasFfmpeg(),
      editor: existsSync(program),
      speech: Object.keys(SPEECH_FILES).every((n) => existsSync(join(speech, n.split('/').at(-1)))),
      cache: own,
    }),
  )
} else if (first === 'speech') {
  await installSpeech()
  console.log('The speech model is ready.')
} else if (first === '--folder') {
  const folder = videosFolder(rest[0])
  const args = rest.slice(1)

  if (!COMMANDS.has(args[0])) stop(`${args[0] ?? 'nothing'} is not a command this skill runs`)
  // Long options may be shortened, so every beginning of --overwrite counts.
  if (args.some((arg) => arg.startsWith('--o') && '--overwrite'.startsWith(arg.split('=', 1)[0])))
    stop('this skill never replaces a file; give the output a new name')
  if (!hasFfmpeg()) stop('FFmpeg is not installed on this computer; see "Before the first edit"')
  await installProgram()
  const { status, error } = spawnSync(program, args, {
    cwd: folder,
    env: environment(folder),
    stdio: 'inherit',
  })

  if (error) stop(`the editor did not start: ${error.message}`)
  process.exitCode = status ?? 1
} else stop('use: run.mjs status | speech | --folder "/path/to/videos" edit ...')
