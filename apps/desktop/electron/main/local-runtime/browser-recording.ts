// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { mkdir, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { HELD_REASON, captureHeld, quietly } from '../../mexerica/vault-totp/capture-guard.ts'
import { disown, own, ownedDebugger, owns } from '../../mexerica/vault-totp/recording-owners.ts'

import { harEntry } from './browser-har.ts'
import { snapshotOf, startVideo, stopVideo } from './browser-video.ts'

import type { CdpResponse, CdpRequest, Entry, Headers } from './browser-har.ts'
import type { OpenHelper, Video } from './browser-video.ts'

/** Drops a closed or destroyed tab's recording at once, writing nothing (MEP-804). */
export { endOwner as discardRecording } from '../../mexerica/vault-totp/recording-owners.ts'

/** Response bodies larger than this, or past the recording's total, are left out of the HAR. */
const MAX_BODY_BYTES = 1024 * 1024
const MAX_TOTAL_BODY_BYTES = 64 * 1024 * 1024
/** HARs hold live cookies, so older ones are deleted at the next `record_stop`. */
const KEEP_MS = 24 * 60 * 60 * 1000
/** How many requests `record_stop` lists inline; the HAR file has them all. */
const MAX_SUMMARY_LINES = 200

type Recording = {
  entries: Map<string, Entry>
  done: Entry[]
  /** Wire headers that arrived before their request, which Chromium allows. */
  early: Map<string, Headers>
  bodyBytes: number
  bodiesOmitted: number
  onMessage: Listener
  /** The tab's debugger, read once while the tab lives: a destroyed WebContents throws on it. */
  debug: RecordedTab['debugger']
  /** What the tab shows, when record_start asked for it (browser-video.ts). */
  video?: Video
}
type Listener = (event: unknown, method: string, params: Record<string, unknown>) => void

/** What recording needs of a tab: a Desktop tab's WebContents, or a CLI host page (cli-browser.ts). */
export type RecordedTab = {
  id: number
  debugger: {
    attach(version: string): void
    detach(): void
    isAttached(): boolean
    sendCommand(method: string, params?: object): Promise<unknown>
    on(event: 'message', listener: Listener): unknown
    off(event: 'message', listener: Listener): unknown
  }
  /** Desktop's own capture of the tab, which a hidden window answers when CDP does not. */
  capturePage?: () => Promise<{ isEmpty(): boolean; toJPEG(quality: number): Buffer }>
}
/** Where `record_stop` writes its HAR, and the app named in it. */
export type HarOutput = { dir: string; creator: { name: string; version: string } }

const recordings = new WeakMap<RecordedTab, Recording>()

/**
 * Drops a recording without writing anything: its own listeners and video go, and the debugger
 * too while it still holds it, never a newer recording's of the tab (recording-owners.ts).
 */
function abandon(contents: RecordedTab, recording: Recording): void {
  const mine = disown(contents, recording)

  if (recordings.get(contents) === recording) recordings.delete(contents)
  // Step by step, on the debugger read at the start: a destroyed tab throws, the rest still goes.
  const { debug, video } = recording

  if (video) {
    clearTimeout(video.expiry)
    video.stopped = true
    quietly(() => {
      video.helper.close()
    })
    quietly(() => debug.off('message', video.onMessage))
  }
  quietly(() => debug.off('message', recording.onMessage))
  if (mine)
    quietly(() => {
      if (debug.isAttached()) debug.detach()
    })
}

/**
 * Starts capturing a tab's network traffic over its own debugger, so the page keeps its session;
 * with `video`, also what it shows, encoded in the helper page that opens.
 */
export async function startRecording(contents: RecordedTab, video?: OpenHelper): Promise<void> {
  if (captureHeld()) throw new Error(HELD_REASON)
  // Owned too: a record_stop still finishing holds the debugger.
  if (recordings.has(contents) || owns(contents)) throw new Error('This tab is already recording.')
  const debug = contents.debugger

  try {
    debug.attach('1.3')
  } catch {
    throw new Error('The tab is already being debugged (close its DevTools) and cannot record.')
  }
  const recording: Recording = {
    entries: new Map(),
    done: [],
    early: new Map(),
    bodyBytes: 0,
    bodiesOmitted: 0,
    onMessage: (_event, method, params) => {
      onNetworkEvent(recording, method, params)
    },
    debug,
  }
  // Ended: a Vault setup window opened while this start awaited (MEP-804).
  const ended = () => !owns(contents, recording)
  const snapshot = snapshotOf(contents)

  debug.on('message', recording.onMessage)
  recordings.set(contents, recording)
  own(contents, recording, () => {
    abandon(contents, recording)
  })
  await debug.sendCommand('Network.enable')
  if (ended()) throw new Error(HELD_REASON)
  if (video)
    // Through the owned debugger: once ended, the video it starts reaches the tab no more.
    recording.video = await startVideo(
      ownedDebugger(contents, recording, debug),
      video,
      undefined,
      () => (ended() ? Promise.reject(new Error(HELD_REASON)) : snapshot()),
    ).catch((error: unknown) => {
      // Not recording after all, so record_start may be called again.
      abandon(contents, recording)
      throw error
    })
  // Ended while the video started: the video it brought goes too.
  if (ended()) {
    abandon(contents, recording)
    throw new Error(HELD_REASON)
  }
}

/**
 * Runs what record_stop still needs the debugger for, then lets the debugger go. Any failure lets
 * it go too, so the tab can record again; a setup window opening meanwhile ends it unwritten.
 */
async function letGo<T>(
  contents: RecordedTab,
  recording: Recording,
  ended: () => boolean,
  work: () => Promise<T>,
): Promise<T> {
  let done: T

  try {
    done = await work()
  } catch (error) {
    if (!ended()) abandon(contents, recording)
    throw error
  }
  if (ended()) throw new Error(HELD_REASON)
  disown(contents, recording)
  recording.debug.off('message', recording.onMessage)
  if (recording.debug.isAttached()) recording.debug.detach()

  return done
}

/** Stops the tab's recording and writes it as a HAR file; returns its path and a summary. */
export async function stopRecording(contents: RecordedTab, { dir, creator }: HarOutput) {
  const recording = recordings.get(contents)

  if (!recording) throw new Error('This tab is not recording; start with action "record_start".')
  recordings.delete(contents)
  // Owned until its debugger is let go: a Vault setup window opening meanwhile ends it, unwritten.
  const ended = () => !owns(contents, recording)

  const entries = [...recording.done, ...recording.entries.values()].sort(
    (a, b) => a.started - b.started,
  )
  const name = join(dir, `tab-${String(contents.id)}-${String(Date.now())}`)
  const file = `${name}.har`
  const { har, video } = await letGo(contents, recording, ended, async () => {
    const built = await Promise.all(entries.map(harEntry))

    if (ended()) throw new Error(HELD_REASON)
    await mkdir(dir, { recursive: true, mode: 0o700 })
    // Before the debugger detaches: the video stops its screencast through it.
    // A video that fails to finish is reported as failed, and the HAR is still written.
    const stopped =
      recording.video &&
      (await stopVideo(recording.video, `${name}.webm`).catch((error: unknown) => ({
        failed: error instanceof Error ? error.message : String(error),
      })))

    return { har: built, video: stopped }
  })

  // Best effort: a concurrent record_stop may delete the same files.
  await prune(dir).catch(() => {})
  await writeFile(
    file,
    JSON.stringify({
      log: {
        version: '1.2',
        creator,
        entries: har,
      },
    }),
    { mode: 0o600 },
  )

  return {
    file,
    requests: entries.length,
    bodiesOmitted: recording.bodiesOmitted,
    ...(video ? { video } : {}),
    // Query strings can carry tokens; the HAR keeps the full URL.
    summary: entries
      .slice(0, MAX_SUMMARY_LINES)
      .map(
        (e) =>
          `${e.request.method} ${e.error ?? String(e.response?.status ?? '-')} ${e.request.url.split(/[?#]/)[0] ?? ''}`,
      ),
  }
}

async function prune(dir: string): Promise<void> {
  for (const name of await readdir(dir)) {
    const path = join(dir, name)

    if (Date.now() - (await stat(path)).mtimeMs > KEEP_MS) await rm(path, { force: true })
  }
}

function onNetworkEvent(
  recording: Recording,
  method: string,
  params: Record<string, unknown>,
): void {
  const id = params.requestId as string
  const entry = recording.entries.get(id)

  if (method === 'Network.requestWillBeSent') {
    // A redirect reuses the request id: the hop so far ends with the redirect response.
    if (entry && params.redirectResponse) {
      entry.response = params.redirectResponse as CdpResponse
      entry.ended = params.timestamp as number
      recording.done.push(entry)
    }
    const request = params.request as CdpRequest
    const wire = recording.early.get(id)

    recording.early.delete(id)
    recording.entries.set(id, {
      started: params.timestamp as number,
      wallTime: params.wallTime as number,
      request: { ...request, headers: wire ?? request.headers },
      wire: wire !== undefined,
    })
  } else if (method === 'Network.requestWillBeSentExtraInfo') {
    // Carries the headers the browser actually sent, Cookie included.
    if (entry && !entry.wire) {
      entry.request.headers = params.headers as Headers
      entry.wire = true
    } else recording.early.set(id, params.headers as Headers)
  } else if (!entry) {
    return
  } else if (method === 'Network.responseReceived') {
    const response = params.response as CdpResponse

    // Extra-info headers that arrived first are the ones actually on the wire.
    entry.response = { ...response, headers: entry.response?.headers ?? response.headers }
  } else if (method === 'Network.responseReceivedExtraInfo') {
    entry.response = { ...entry.response, headers: params.headers as Headers } as CdpResponse
  } else if (method === 'Network.loadingFinished') {
    entry.ended = params.timestamp as number
    entry.size = params.encodedDataLength as number
    fetchBody(recording, id, entry)
  } else if (method === 'Network.loadingFailed') {
    entry.ended = params.timestamp as number
    entry.error = params.errorText as string
  }
}

/** Fetches a finished response's body now, before Chromium may evict it, within the size caps. */
function fetchBody(recording: Recording, id: string, entry: Entry): void {
  const size = entry.size ?? 0

  if (size > MAX_BODY_BYTES || recording.bodyBytes + size > MAX_TOTAL_BODY_BYTES) {
    recording.bodiesOmitted++

    return
  }
  recording.bodyBytes += size
  entry.body = recording.debug
    .sendCommand('Network.getResponseBody', { requestId: id })
    .catch(() => {}) as Entry['body']
}
