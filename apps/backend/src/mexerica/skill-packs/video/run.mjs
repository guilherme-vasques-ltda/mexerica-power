// The only way the video editing skill runs ffmpeg-skill (https://github.com/kajisho5/ffmpeg-skill, MIT).
// It keeps to one version, checked by its hash; lets that program read and write only the folder the
// person named and this skill's own cache; and never lets it replace a file.
// The work goes on by itself while the command that asked for it comes and goes: a computer's commands are
// stopped after 30 seconds, and an edit takes minutes.
import { spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { homedir } from 'node:os'
import { delimiter, dirname, join, resolve, sep } from 'node:path'
import { setTimeout as pause } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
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
/** Short of the 30 seconds a command gets, with room for a slow start. */
const PATIENCE = 20_000
/** An answer nobody came back for says nothing about the files of today. */
const KEPT_FOR = 60 * 60_000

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

function allowed(args) {
  if (!COMMANDS.has(args[0])) stop(`${args[0] ?? 'nothing'} is not a command this skill runs`)
  // Long options may be shortened, so every beginning of --overwrite counts.
  if (args.some((arg) => arg.startsWith('--o') && '--overwrite'.startsWith(arg.split('=', 1)[0])))
    stop('this skill never replaces a file; give the output a new name')
}

async function work(folder, args) {
  if (!folder) {
    await installSpeech()
    console.log('The speech model is ready.')

    return 0
  }
  allowed(args)
  await installProgram()
  const { status, error } = spawnSync(program, args, {
    cwd: videosFolder(folder),
    env: environment(videosFolder(folder)),
    stdio: 'inherit',
    windowsHide: true,
  })

  if (error) stop(`the editor did not start: ${error.message}`)

  return status ?? 1
}

function alive(pid) {
  try {
    process.kill(pid, 0)

    return true
  } catch (error) {
    return error.code === 'EPERM'
  }
}

/** Starts this script again on its own, out of reach of whoever stops the command that asked. */
function start(job, call) {
  const [out, err] = ['out', 'err'].map((name) => openSync(join(job, name), 'w'))
  const worker = spawn(process.execPath, [fileURLToPath(import.meta.url), 'job', job, ...call], {
    detached: true,
    windowsHide: true,
    stdio: ['ignore', out, err],
  })

  closeSync(out)
  closeSync(err)
  if (!worker.pid) stop('the work could not be started')
  save(join(job, 'pid'), String(worker.pid))
  worker.unref()
}

/** Does the work, or joins the same work already going, and answers within the time a command gets. */
async function ask(...call) {
  const until = Date.now() + PATIENCE
  const id = createHash('sha256').update(JSON.stringify(call)).digest('hex').slice(0, 16)
  const job = join(own, 'jobs', id)
  const [exit, pid] = ['exit', 'pid'].map((name) => join(job, name))
  const forget = () =>
    rmSync(job, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 })

  if (existsSync(exit) && Date.now() - statSync(exit).mtimeMs > KEPT_FOR) forget()
  mkdirSync(dirname(job), { recursive: true })
  try {
    mkdirSync(job)
    start(job, call)
  } catch (error) {
    if (error.code !== 'EEXIST') throw error
  }

  while (Date.now() < until) {
    // Asked before the answer is looked for: work that ends in between has left one.
    const gone = existsSync(pid) && !alive(Number(readFileSync(pid, 'utf8')))

    if (existsSync(exit) || gone) {
      const code = existsSync(exit) ? Number(readFileSync(exit, 'utf8')) : 1

      process.stdout.write(readFileSync(join(job, 'out')))
      process.stderr.write(readFileSync(join(job, 'err')))
      if (!existsSync(exit)) console.error('error: the work was stopped before it ended')
      forget()

      return code
    }
    await pause(200)
  }
  if (!existsSync(pid)) {
    forget()
    stop('the work did not start; run the same command again')
  }
  const seconds = Math.round((Date.now() - statSync(pid).mtimeMs) / 1000)

  console.log(
    `STILL WORKING, ${seconds} s so far. Nothing failed. Run this same command again, word for word, to wait for the result.`,
  )

  return 75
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
  process.exitCode = await ask()
} else if (first === '--folder') {
  const folder = videosFolder(rest[0])
  const args = rest.slice(1)

  allowed(args)
  if (!hasFfmpeg()) stop('FFmpeg is not installed on this computer; see "Before the first edit"')
  process.exitCode = await ask(folder, ...args)
} else if (first === 'job' && dirname(rest[0] ?? '') === join(own, 'jobs')) {
  const [job, folder, ...args] = rest

  process.on('exit', (code) => save(join(job, 'exit'), String(code)))
  process.exitCode = await work(folder, args)
} else stop('use: run.mjs status | speech | --folder "/path/to/videos" edit ...')
