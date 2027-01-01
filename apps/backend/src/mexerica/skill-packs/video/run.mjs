// The only way the video editing skill runs ffmpeg-skill (https://github.com/kajisho5/ffmpeg-skill, MIT).
// It keeps to one version, checked by its hash; lets that program read and write only the folder the
// person named and this skill's own cache; and never lets it replace a file.
// The work goes on by itself while the command that asked for it comes and goes: a computer's commands are
// stopped after 30 seconds, and an edit takes minutes. It lives only as long as the agent's answer, which
// Mexerica marks with a file: Stop takes the file away, and the work ends and cleans up after itself.
import { spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  appendFileSync,
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readdirSync,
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
import { fileURLToPath, pathToFileURL } from 'node:url'
import { brotliDecompressSync, gunzipSync } from 'node:zlib'

const VERSION = '5.6.11'
const PACKAGE = {
  url: `https://registry.npmjs.org/ffmpeg-skill/-/ffmpeg-skill-${VERSION}.tgz`,
  sha256: '1de05ebf8a26eaf8cea8107cc915f6c0cbbd55210b612b5c97ec8313cb5b5177',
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

const TURN_FILE = '.mexerica-turn.json'

/** The file that is there while the agent's answer runs, in a folder above this one. */
function findTurn() {
  const folders = [process.env.NUPHOS_SESSION_HOME]

  for (let at = dirname(fileURLToPath(import.meta.url)); at !== dirname(at); at = dirname(at))
    folders.push(at)

  return folders
    .filter(Boolean)
    .map((folder) => join(folder, TURN_FILE))
    .find(existsSync)
}

const turnFile = ['launch', 'job'].includes(process.argv[2]) ? process.argv[3] : findTurn()

if (!turnFile)
  stop(
    'there is no answer of the agent running, so Stop could not reach this work. If you are answering the person right now, their Mexerica is too old for this skill: ask them to update the app.',
  )
let turn

try {
  turn = JSON.parse(readFileSync(turnFile, 'utf8'))
} catch {
  stop('the person stopped this')
}
const own = join(turn.programs, 'video')
const program = join(own, 'program', VERSION, windows ? 'ffmpeg-skill.exe' : 'ffmpeg-skill')
const models = join(own, 'models')
const speech = join(models, 'whisper-small')
const { fetchFfmpeg, ffmpegFolder, hasFetchedFfmpeg } = await import(
  pathToFileURL(turn.ffmpeg).href
)
const { download } = await import(new URL('./fetched-program.mjs', pathToFileURL(turn.ffmpeg)).href)

/** Whole or not at all, also when two runs start at once. */
function save(file, bytes, mode) {
  const part = `${file}.${process.pid}`

  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(part, bytes, { mode })
  renameSync(part, file)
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

/** Downloads one file whole, or leaves nothing. */
async function fetched(file, source, signal) {
  const part = `${file}.${process.pid}`

  mkdirSync(dirname(file), { recursive: true })
  try {
    await download(source, part, signal)
    renameSync(part, file)
  } finally {
    rmSync(part, { force: true, maxRetries: 5 })
  }
}

async function installProgram(signal) {
  if (existsSync(program)) return
  console.error('Downloading the video editor once (42 MB)…')
  const packed = `${program}.tgz`

  await fetched(packed, PACKAGE, signal)
  const system = `${process.platform}-${windows ? 'x64' : process.arch}`
  const tar = gunzipSync(readFileSync(packed))

  save(program, brotliDecompressSync(entry(tar, `package/programs/${system}.br`)), 0o755)
  rmSync(packed, { force: true, maxRetries: 5 })
}

async function installSpeech(signal) {
  for (const [name, sha256] of Object.entries(SPEECH_FILES)) {
    const file = join(speech, name.split('/').at(-1))

    if (existsSync(file)) continue
    console.error(`Downloading the speech model once (250 MB): ${name}…`)
    await fetched(file, { url: SPEECH + name, sha256 }, signal)
  }
}

async function prepare(withSpeech, signal) {
  if (!hasFfmpeg()) {
    console.error('Downloading FFmpeg once…')
    await fetchFfmpeg({ signal, base: turn.programs })
  }
  await installProgram(signal)
  if (withSpeech) await installSpeech(signal)
  console.log(`Ready: FFmpeg, the video editor${withSpeech ? ' and the speech model' : ''}.`)

  return 0
}

/** Apps opened from the desktop often miss the folders where package managers put FFmpeg. */
function searchPath() {
  const local = process.env.LOCALAPPDATA

  return [
    process.env.PATH ?? process.env.Path,
    ...(windows
      ? [local && join(local, 'Microsoft', 'WinGet', 'Links')]
      : ['/opt/homebrew/bin', '/usr/local/bin']),
    // Last: what the person has comes first.
    hasFetchedFfmpeg(turn.programs) && ffmpegFolder(turn.programs),
  ]
    .filter(Boolean)
    .join(delimiter)
}

function environment(folder, temporary) {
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
    spawnSync(name, ['-version'], {
      env: { ...process.env, PATH: searchPath() },
      stdio: 'ignore',
      windowsHide: true,
    })

  return ['ffmpeg', 'ffprobe'].every((name) => run(name).status === 0)
}

function allowed(args) {
  if (!COMMANDS.has(args[0])) stop(`${args[0] ?? 'nothing'} is not a command this skill runs`)
  // Long options may be shortened, so every beginning of --overwrite counts.
  if (args.some((arg) => arg.startsWith('--o') && '--overwrite'.startsWith(arg.split('=', 1)[0])))
    stop('this skill never replaces a file; give the output a new name')
}

/** Ends the editor and everything it started, at once. */
function kill(child) {
  if (windows) spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true })
  else
    try {
      process.kill(-child.pid, 'SIGKILL')
    } catch {
      // It had ended.
    }
}

/** What an editor that was ended leaves beside the videos: hidden files with its process number. */
function clean(folder, pid) {
  const its = new RegExp(`\\.ffskill-[^.]*(?<!\\d)${pid}(?!\\d)`, 'u')

  for (const name of readdirSync(folder, { recursive: true }).map(String)) {
    const file = join(folder, name)

    if (!name.includes('.ffskill-')) continue
    if (its.test(name) || (name.endsWith('.ffskill-lock') && holder(file) === String(pid)))
      rmSync(file, { force: true, maxRetries: 10, retryDelay: 100 })
  }
}

function holder(lock) {
  try {
    return readFileSync(lock, 'utf8').trim()
  } catch {
    return undefined
  }
}

async function edit(folder, args, job, signal) {
  allowed(args)
  const videos = videosFolder(folder)
  const temporary = join(job, 'tmp')

  await installProgram(signal)
  signal.throwIfAborted()
  mkdirSync(temporary)
  const output = ['out', 'err'].map((name) => openSync(join(job, name), 'a'))
  const child = spawn(program, args, {
    cwd: videos,
    env: environment(videos, temporary),
    stdio: ['ignore', ...output],
    // A group of its own, so that it can be ended with what it started.
    detached: !windows,
    windowsHide: true,
  })

  for (const file of output) closeSync(file)
  const ended = new Promise((resolve, reject) => {
    child.once('error', (error) => reject(new Error(`the editor did not start: ${error.message}`)))
    child.once('exit', (code) => resolve(code ?? 1))
  })
  const end = () => kill(child)

  signal.addEventListener('abort', end, { once: true })
  try {
    const code = await ended

    if (signal.aborted) clean(videos, child.pid)
    signal.throwIfAborted()

    return code
  } finally {
    signal.removeEventListener('abort', end)
  }
}

/** Removes the work's own folder, or leaves it: the end of the work does not wait for it. */
function discard(folder) {
  try {
    rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
  } catch {
    // The same command removes it before it starts again.
  }
}

/** Whether the agent's answer still runs. One that cannot be read now is being written. */
function answering() {
  if (!existsSync(turnFile)) return false
  try {
    return alive(JSON.parse(readFileSync(turnFile, 'utf8')).pid)
  } catch {
    return true
  }
}

function alive(pid) {
  try {
    process.kill(pid, 0)

    return true
  } catch (error) {
    return error.code === 'EPERM'
  }
}

const again = (...args) => [fileURLToPath(import.meta.url), ...args]

/**
 * Starts this script again on its own, out of reach of whoever stops the command that asked. Windows
 * ends a command with every process whose parent it was, so the one that starts the work leaves at
 * once: the work is then nobody's child, and lives to remove its unfinished files.
 */
function start(job, call) {
  spawnSync(process.execPath, again('launch', turnFile, job, ...call), { windowsHide: true })
}

function launch(job, call) {
  for (const name of ['out', 'err']) writeFileSync(join(job, name), '')
  const worker = spawn(process.execPath, again('job', turnFile, job, ...call), {
    detached: true,
    windowsHide: true,
    stdio: 'ignore',
  })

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

  const age = (file) => Date.now() - statSync(file).mtimeMs
  const unfinished = () =>
    existsSync(pid) ? !alive(Number(readFileSync(pid, 'utf8'))) : existsSync(job) && age(job) > 5000

  const over = existsSync(exit) ? age(exit) > KEPT_FOR : unfinished()

  if (over) forget()
  mkdirSync(dirname(job), { recursive: true })
  try {
    mkdirSync(job)
    start(job, call)
  } catch (error) {
    if (error.code !== 'EEXIST') throw error
  }

  while (Date.now() < until) {
    if (!answering())
      stop('the person stopped this; the work ended and its unfinished files are gone')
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
    }),
  )
} else if (
  first === 'prepare' &&
  (rest.length === 0 || (rest.length === 1 && rest[0] === 'speech'))
) {
  process.exitCode = await ask('prepare', ...rest)
} else if (first === '--folder') {
  const folder = videosFolder(rest[0])
  const args = rest.slice(1)

  allowed(args)
  if (!hasFfmpeg()) stop('FFmpeg is not on this computer; see "Before the first edit"')
  process.exitCode = await ask('edit', folder, ...args)
} else if (first === 'launch' && dirname(rest[1] ?? '') === join(own, 'jobs')) {
  launch(rest[1], rest.slice(2))
} else if (first === 'job' && dirname(rest[1] ?? '') === join(own, 'jobs')) {
  const [, job, kind, ...args] = rest

  // Kept by name, not held open: Windows does not remove a folder while a file in it is open.
  for (const [say, file] of [
    ['log', 'out'],
    ['error', 'err'],
  ]) {
    const print = console[say]

    console[say] = (text) => {
      print(text)
      appendFileSync(join(job, file), `${text}\n`)
    }
  }
  const ended = new AbortController()
  const watch = setInterval(() => {
    if (!answering()) ended.abort(new Error('the person stopped this'))
  }, 250)
  let code = 1

  try {
    code =
      kind === 'prepare'
        ? await prepare(args[0] === 'speech', ended.signal)
        : await edit(args[0], args.slice(1), job, ended.signal)
  } catch (error) {
    console.error(`error: ${error.message}${error.cause?.code ? ` (${error.cause.code})` : ''}`)
  }
  clearInterval(watch)
  discard(join(job, 'tmp'))
  // Nobody asks for stopped work again: the next answer starts it anew.
  if (ended.signal.aborted) discard(job)
  else save(join(job, 'exit'), String(code))
  process.exit(code)
} else stop('use: run.mjs status | prepare [speech] | --folder "/path/to/videos" edit ...')
