// Mexerica: what a file the person attached is, read from the copy on this computer, with the limits
// the app keeps for selected files. Nothing here leaves the computer.
import { execFile } from 'node:child_process'
import { lstatSync, readFileSync, realpathSync } from 'node:fs'
import { request } from 'node:http'
import { basename } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

import { fetchedFfmpeg, hasFetchedFfmpeg } from './ffmpeg.mjs'
import { readPdf } from './pdf-text.mjs'

const run = promisify(execFile)

export const LIMITS = {
  bytes: 25_000_000,
  audioMs: 20 * 60_000,
  videoBytes: 16_000_000,
  videoMs: 60_000,
  frames: 12,
}
const MAX_EDGE = 960
// The first call may install it on a server's runtime.
const FFMPEG_MS = 90_000
const APP_MS = 60_000
const VIDEO = { mp4: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm' }
const KINDS = { pdf: 'pdf', wav: 'audio', mp3: 'audio', m4a: 'audio', aac: 'audio', ogg: 'audio' }
for (const extension of ['oga', 'opus', 'flac', 'aiff', 'wma', 'amr']) KINDS[extension] = 'audio'
for (const extension of [...Object.keys(VIDEO), 'm4v', 'mkv', 'avi']) KINDS[extension] = 'video'

const extensionOf = (name) => name.split('.').at(-1).toLowerCase()
export const fileKind = (name) => (name.includes('.') ? KINDS[extensionOf(name)] : undefined)

/** A failure the person can be told about: `code` names it. */
export const fileError = (code) => Object.assign(new Error(code), { code })

// Only a file this turn's attachment job placed (attachment-job.mjs): a message that merely names
// another path of this computer sends nothing.
const PLACED = /[\\/]mexerica-attachments-[A-Za-z0-9_-]+[\\/]0[\\/][^\\/]+$/u
// How a prompt names one: as pi-acp writes a link, or as OpenAB does, [name](address), with the
// person's text right after it.
const LINK = /(^\[Context\] |\]\()(?=(file:\/\/\S+))/gmu
const OWN_TOOL = /nuphos[-_]tools_+([a-z_]+)$/u
// The server's tool that runs the others, for what Pi does not get declared on its own (MEP-2912).
const DISPATCHER = 'nuphos_tool'

function placed(address) {
  try {
    const path = realpathSync(address)
    const stat = lstatSync(path)
    return PLACED.test(path) && stat.isFile() ? { path, size: stat.size } : undefined
  } catch {
    return undefined // Not a file of this computer.
  }
}

/** The file a link leads to: a name may hold the bracket that also ends the link. */
function linked(mark, address) {
  const ends = [...address.matchAll(/\)/gu)].map(({ index }) => index).reverse()
  for (const end of mark === '](' ? ends : [address.length]) {
    const file = URL.canParse(address.slice(0, end)) && placed(new URL(address.slice(0, end)))
    if (file) return file
  }
  return undefined
}

/** The PDF, audio and video among `files`, in order, each once. */
function media(files) {
  const found = new Map()
  for (const file of files) {
    const name = file && basename(file.path)
    const kind = name && fileKind(name)
    if (kind) found.set(file.path, { ...file, name, kind })
  }
  return [...found.values()]
}

/** The PDF, audio and video files a prompt carries. */
export const attachedMedia = (prompt) =>
  media([...String(prompt ?? '').matchAll(LINK)].map(([, mark, address]) => linked(mark, address)))

/** One of Mexerica's tools by its own name and arguments, whichever way the agent called it. */
function ownCall(toolName, input) {
  const name = OWN_TOOL.exec(toolName)?.[1]
  return name === DISPATCHER ? { name: input?.tool, input: input?.arguments } : { name, input }
}

/**
 * The same, for what people posted in the Agent's chat: the app's messages are posts there, and
 * channel_read brings their files. Looking back over older posts fetches nothing to send.
 */
export function postedMedia({ toolName, input, content, isError }) {
  const call = ownCall(toolName, input)
  if (isError || call.name !== 'channel_read') return []
  if (call.input?.before !== undefined && call.input.limit !== 1) return []
  try {
    const { messages } = JSON.parse(content.map(({ text }) => text ?? '').join(''))
    const posts = messages.filter(({ sender }) => sender?.type === 'user')
    return media(posts.flatMap(({ files = [] }) => files.map(({ path }) => placed(path))))
  } catch {
    return [] // Not a page of posts.
  }
}

/** The length of a mono 16-bit PCM WAV of 8 to 48 kHz, the only recording that is sent. */
export function wavDurationMs(bytes) {
  const text = (from, to) => bytes.toString('latin1', from, to)
  if (
    bytes.length <= 44 ||
    text(0, 4) !== 'RIFF' ||
    text(8, 16) !== 'WAVEfmt ' ||
    bytes.readUInt32LE(4) !== bytes.length - 8 ||
    bytes.readUInt32LE(16) !== 16 ||
    bytes.readUInt16LE(20) !== 1 ||
    bytes.readUInt16LE(22) !== 1 ||
    bytes.readUInt16LE(32) !== 2 ||
    bytes.readUInt16LE(34) !== 16 ||
    text(36, 40) !== 'data'
  )
    throw fileError('format')
  const rate = bytes.readUInt32LE(24)
  const pcm = bytes.readUInt32LE(40)
  if (
    rate < 8000 ||
    rate > 48_000 ||
    bytes.readUInt32LE(28) !== rate * 2 ||
    pcm !== bytes.length - 44 ||
    pcm % 2 !== 0
  )
    throw fileError('format')
  return Math.ceil((pcm * 1000) / (rate * 2))
}

function videoMime(name, bytes) {
  const mime = VIDEO[extensionOf(name)]
  const webm = bytes.length > 4 && bytes.readUInt32BE(0) === 0x1a45dfa3
  const iso = bytes.toString('latin1', 4, 8) === 'ftyp'
  if (!mime || (mime === 'video/webm' ? !webm : !iso)) throw fileError('format')
  return mime
}

/** The computer's own program, or the copy Mexerica downloaded when the person agreed to it. */
async function ffmpeg(name, args, options = {}, program = name) {
  try {
    const { stdout } = await run(program, ['-v', 'error', '-protocol_whitelist', 'file', ...args], {
      timeout: FFMPEG_MS,
      maxBuffer: 16 * 1024 * 1024,
      windowsHide: true,
      ...options,
    })
    return stdout
  } catch (error) {
    if (options.signal?.aborted) throw error
    if (error?.code !== 'ENOENT' && error?.code !== 127) throw fileError('format')
    if (program !== name || !hasFetchedFfmpeg()) throw fileError('no_ffmpeg')
    return ffmpeg(name, args, options, fetchedFfmpeg(name))
  }
}

/** The video read by the app this agent runs in (main/mexerica/pi-video.ts), which needs no program. */
async function appDecoder(url, file, mode, signal) {
  const sent = request(`${url}/${mode}`, {
    method: 'POST',
    agent: false,
    signal,
    timeout: APP_MS,
    headers: {
      authorization: `Bearer ${process.env.MEXERICA_VIDEO_DECODER_KEY ?? ''}`,
      'content-type': file.mime,
      'content-length': file.bytes.length,
    },
  })
  const response = await new Promise((resolve, reject) => {
    sent.once('response', resolve)
    sent.once('error', reject)
    sent.once('timeout', () => sent.destroy(new Error('timeout')))
    sent.end(file.bytes)
  })
  const chunks = []
  for await (const chunk of response) chunks.push(chunk)
  const answer = JSON.parse(Buffer.concat(chunks).toString('utf8'))
  if (response.statusCode !== 200) throw fileError(answer.code)
  return {
    durationMs: answer.durationMs,
    frames: answer.frames.map(({ atMs, data }) => ({ atMs, bytes: Buffer.from(data, 'base64') })),
  }
}

/** The app reads the video first; a codec it does not know is left to an ffmpeg, if there is one. */
async function decoded(file, mode, signal, byFfmpeg) {
  const url = process.env.MEXERICA_VIDEO_DECODER
  if (!url) return byFfmpeg()
  let failure
  try {
    return await appDecoder(url, file, mode, signal)
  } catch (error) {
    signal?.throwIfAborted()
    if (error.code === 'limit') throw error
    failure = error
  }
  return byFfmpeg().catch((error) => {
    throw error.code === 'no_ffmpeg' ? failure : error
  })
}

export function frameTimes(durationMs) {
  const count = Math.min(LIMITS.frames, Math.max(1, Math.floor(durationMs / 1000)))
  return Array.from({ length: count }, (_, i) => Math.floor(((i + 0.5) * durationMs) / count))
}

/** Still images of a video, evenly spaced, as JPEG. */
export const videoFrames = async (file, signal) =>
  (
    await decoded(file, 'frames', signal, async () => ({
      frames: await ffmpegFrames(file, signal),
    }))
  ).frames

async function ffmpegFrames(file, signal) {
  const frames = []
  for (const atMs of frameTimes(file.durationMs)) {
    const jpeg = await ffmpeg(
      'ffmpeg',
      [
        ...['-ss', String(atMs / 1000), '-i', file.path, '-frames:v', '1'],
        '-vf',
        `scale=${String(MAX_EDGE)}:${String(MAX_EDGE)}:force_original_aspect_ratio=decrease`,
        ...['-f', 'image2pipe', '-c:v', 'mjpeg', 'pipe:1'],
      ],
      { encoding: 'buffer', signal },
    )
    if (jpeg.length === 0) throw fileError('format')
    frames.push({ atMs, bytes: jpeg })
  }
  return frames
}

/** The file with its bytes and its pages or length, or the reason it cannot be sent. */
export async function inspectFile(file, signal) {
  if (file.size === 0) throw fileError('format')
  if (file.size > (file.kind === 'video' ? LIMITS.videoBytes : LIMITS.bytes))
    throw fileError('limit')
  const bytes = readFileSync(file.path)
  if (file.kind === 'pdf') {
    if (bytes.toString('latin1', 0, 5) !== '%PDF-') throw fileError('format')
    const pdf = await readPdf(file.path).catch(() => {
      throw fileError('format')
    })
    return { ...file, ...pdf, bytes, mime: 'application/pdf' }
  }
  if (file.kind === 'audio') {
    const durationMs = wavDurationMs(bytes)
    if (durationMs > LIMITS.audioMs) throw fileError('limit')
    return { ...file, durationMs, bytes, mime: 'audio/wav' }
  }
  const mime = videoMime(file.name, bytes)
  const video = { ...file, bytes, mime }
  const { durationMs } = await decoded(video, 'native', signal, async () => {
    const seconds = await ffmpeg(
      'ffprobe',
      ['-show_entries', 'format=duration', '-of', 'csv=p=0', file.path],
      { signal },
    )
    return { durationMs: Math.floor(Number(seconds) * 1000) }
  })
  if (!(durationMs > 0)) throw fileError('format')
  if (durationMs > LIMITS.videoMs) throw fileError('limit')
  return { ...video, durationMs }
}
