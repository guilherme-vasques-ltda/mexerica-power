import { isRecord } from '../src/mexerica/chrome-agent/arguments.ts'

import { pair, POLL_ALARM, post, SESSION_KEY, validCommand } from './bridge-client.ts'
import { BrowserControl } from './browser-control.ts'
import { chrome } from './chrome-api.ts'
import { installChromePageRuntime } from './mexerica/page-runtime.ts'

import type { Connection } from './bridge-client.ts'
import type { Sender } from './chrome-api.ts'

let connection: Connection | undefined
let pending: AbortController | undefined
let polling: AbortController | undefined
let stopping: Promise<void> = Promise.resolve()

declare const __SKYBERGA_CHROME_PAGES__: boolean

const chromePages = typeof __SKYBERGA_CHROME_PAGES__ !== 'undefined' && __SKYBERGA_CHROME_PAGES__

const send = (
  current: Connection,
  endpoint: string,
  data: Record<string, unknown> = {},
  signal?: AbortSignal,
) => post(current.port, endpoint, data, current.token, signal)

const control = new BrowserControl(async (leaseId, tab) => {
  const current = connection

  if (current) await send(current, 'event', { type: 'hand-back', leaseId, tab })
})

const ready = Promise.all([
  chrome.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' }),
  chrome.storage.session.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' }),
]).then(async () => {
  // A new worker cannot prove tab ownership that lived in the previous one.
  const stored = await chrome.storage.session.get([SESSION_KEY])
  const previous = stored[SESSION_KEY] as Connection | undefined

  await chrome.storage.session.remove([SESSION_KEY])
  if (previous) void send(previous, 'disconnect').catch(() => {})
})

if (chromePages) installChromePageRuntime(ready)

function stop(): Promise<void> {
  control.release(true)
  pending?.abort()
  polling?.abort()
  const previous = connection

  connection = undefined
  pending = undefined
  polling = undefined
  stopping = Promise.all([
    chrome.storage.session.remove([SESSION_KEY]),
    chrome.alarms.clear(POLL_ALARM),
  ]).then(() => {
    if (previous) void send(previous, 'disconnect').catch(() => {})
  })

  return stopping
}

async function poll(current: Connection, abort: AbortController): Promise<void> {
  try {
    while (Date.now() < current.expiresAt) {
      if (connection !== current || abort.signal.aborted) return
      const envelope = await send(current, 'poll', {}, abort.signal)

      if (abort.signal.aborted) return
      if (!isRecord(envelope)) throw new Error('Invalid poll')
      if (!envelope.command) {
        await control.heartbeat(typeof envelope.leaseId === 'string' ? envelope.leaseId : undefined)
        continue
      }
      const command = envelope.command

      if (!validCommand(command, current.connectionId)) throw new Error('Invalid command')
      const result = await control.execute(command, current.policy)

      if (abort.signal.aborted || connection !== current) return
      await send(
        current,
        'result',
        {
          id: command.id,
          connectionId: command.connectionId,
          leaseId: command.leaseId,
          sequence: command.sequence,
          ...result,
        },
        abort.signal,
      )
    }
  } catch {
    // Any ambiguous delivery ends this pairing, so an input is never replayed.
  } finally {
    if (connection === current) await stop()
  }
}

async function connect(invite: string, origins: string[]): Promise<void> {
  await stopping
  if (pending || connection) throw new Error('Already connected')
  const abort = new AbortController()

  pending = abort
  try {
    const current = await pair(invite, origins, abort.signal)

    if (abort.signal.aborted) return
    connection = current
    await chrome.storage.session.set({ [SESSION_KEY]: current })
    if (abort.signal.aborted) return
    const worker = new AbortController()

    polling = worker
    await chrome.alarms.create(POLL_ALARM, { periodInMinutes: 0.5 })
    if (!worker.signal.aborted) void poll(current, worker).catch(() => {})
  } catch (error) {
    if (pending === abort) await stop()
    throw error
  } finally {
    if (pending === abort) pending = undefined
  }
}

async function message(raw: Record<string, unknown>, sender: Sender): Promise<object> {
  await ready
  if (raw.type === 'document-stop') {
    const tab = control.tabs.currentSender(sender)

    if (!tab || sender.frameId !== 0 || raw.leaseId !== tab.leaseId) return { ok: false }
    await stop()

    return { ok: true }
  }
  if (sender.tab || sender.url !== chrome.runtime.getURL('popup.html')) return { ok: false }
  if (raw.type === 'status')
    return { ok: true, connected: Boolean(connection), paused: control.isPaused() }
  if (raw.type === 'stop') {
    await stop()

    return { ok: true }
  }
  if (raw.type === 'hand-back') {
    await control.returnToAgent()

    return { ok: true }
  }
  if (raw.type === 'pair' && typeof raw.invite === 'string' && Array.isArray(raw.origins)) {
    const origins = raw.origins.filter((origin): origin is string => typeof origin === 'string')

    await connect(raw.invite, origins)

    return { ok: true }
  }

  return { ok: false }
}

chrome.runtime.onMessage.addListener((raw, sender, respond) => {
  if (sender.id !== chrome.runtime.id || !isRecord(raw)) return
  if (
    chromePages &&
    (raw.type === 'page-pair' || raw.type === 'page-permission' || raw.type === 'page-stop')
  )
    return
  void message(raw, sender).then(respond, () => respond({ ok: false }))

  return true
})
chrome.alarms.onAlarm.addListener(({ name }) => {
  if (name === POLL_ALARM && connection && connection.expiresAt <= Date.now())
    void stop().catch(() => {})
})
