// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { isWatchLine, WATCH_TEXT_MAX } from '../../../../../../../packages/skyberga/src/watch.ts'
import { isOwnApp } from '../../../../mexerica/own-desktop.ts'
import { redactAxLabel } from '../decision-redaction.ts'
import { workInCourse } from '../../../../../../../packages/skyberga/src/bar.ts'
import { matchesProtectedApp, systemApps, isShellSurface } from '../surface-policy.ts'
import { matches } from '../session-link.ts'
import { watchReader } from './read.ts'
import { conditionOf, localEvidence, stopWords } from './policy.ts'
import { createWatch } from './watch.ts'
import type { WatchFrame, WatchRequest } from '../../../../../../../packages/skyberga/src/watch.ts'
import type { createDesktopSession } from '../desktop-session.ts'
import type { Sample } from '../surface-look.ts'

type Core = NonNullable<ReturnType<typeof createDesktopSession>>
type Scope = NonNullable<ReturnType<Core['active']>>
type Choice = Pick<
  Sample,
  'appPid' | 'windowId' | 'appName' | 'windowTitle' | 'startTime' | 'bundleId' | 'focused'
>
const run = promisify(execFile)
const clean = (value: string) => redactAxLabel(value).slice(0, 160)
const route = (teamId: string) => `/teams/${encodeURIComponent(teamId)}/skyberga/watch`
const api = async () => (await import('../../../../agent/http.ts')).callJson

const query = ({ teamId, conversationId, deviceId }: Scope) =>
  `${route(teamId)}?${new URLSearchParams({ conversationId, deviceId })}`

async function offer(owner: Scope, signal: AbortSignal) {
  const callJson = await api()

  return callJson<{ available?: unknown }>('GET', query(owner), undefined, 5_000, undefined, signal)
}

function usableChoice(value: unknown): value is Choice {
  if (typeof value !== 'object' || value === null) return false
  const item = value as Partial<Choice>

  return (
    typeof item.appPid === 'number' &&
    Number.isSafeInteger(item.appPid) &&
    item.appPid > 0 &&
    typeof item.windowId === 'number' &&
    Number.isSafeInteger(item.windowId) &&
    item.windowId > 0 &&
    typeof item.focused === 'boolean' &&
    typeof item.startTime === 'string' &&
    /^\d+:\d+$/u.test(item.startTime) &&
    [item.appName, item.windowTitle, item.bundleId].every(
      (x) => typeof x === 'string' && x.length > 0,
    )
  )
}

export function createWatchHost(
  core: Core,
  allowed: () => boolean,
  changed: () => void,
  notice: (frame: WatchFrame) => void,
) {
  let frame: WatchFrame | null = null
  let choices: Choice[] = []
  let scope: Scope | null = null
  let target: Sample | null = null
  let request: AbortController | null = null
  let starting = false
  const nowScope = () => (allowed() ? core.active() : null)
  const owns = (owner: Scope) => {
    const active = nowScope()

    return active?.teamId === owner.teamId && matches(owner, active)
  }
  const ready = () => allowed() && core.screenAllowed() && core.appsAllowed()
  const state = () => {
    const active = core.active()

    return active && core.controller.snapshot(active)?.state
  }
  const read = watchReader(
    core,
    () => !ready() || state() !== 'idle' || workInCourse(core.work.activity()),
    async ({ appPid, windowId, startTime }, signal) =>
      run(
        join(core.root, 'skyberga-guard'),
        ['--watch-window', `${appPid}`, `${windowId}`, startTime],
        {
          signal,
          timeout: 2_000,
          maxBuffer: 128,
        },
      )
        .then(({ stdout }) => stdout.trim() === 'closed')
        .catch(() => false),
  )
  const watch = createWatch({
    read,
    match: localEvidence,
    async assess(condition, lines, place, signal) {
      if (!scope || !target || !frame?.ai || !owns(scope) || !ready()) return false
      const { conversationId, deviceId, teamId } = scope

      if (!lines.every(isWatchLine)) return false
      const evidence = lines.map(redactAxLabel).filter(isWatchLine).slice(0, 12)
      const safe = redactAxLabel(condition)

      if (
        !evidence.length ||
        !isWatchLine(safe) ||
        safe.length + evidence.join('\n').length > WATCH_TEXT_MAX
      )
        return false
      const callJson = await api()
      const confirmation = await read(target, signal)

      if (
        signal.aborted ||
        !scope ||
        !owns(scope) ||
        !ready() ||
        confirmation.kind !== 'text' ||
        confirmation.secret ||
        confirmation.place !== place ||
        evidence.some((line) => !confirmation.lines.some((raw) => redactAxLabel(raw) === line))
      )
        return false
      const result = await callJson<{ result?: unknown }>(
        'POST',
        route(teamId),
        { id: randomUUID(), conversationId, deviceId, condition: safe, lines: evidence },
        15_000,
        undefined,
        signal,
      )

      return !signal.aborted && result?.result === 'yes'
    },
    changed(update) {
      if (frame && update) {
        frame = { ...frame, ...update }
        if (!watch.active() && update.phase !== 'stopped') notice(frame)
      } else frame = null
      if (!watch.active()) core.driver.holdProbe(false, 'watch')
      changed()
    },
  })

  async function pick(condition: string) {
    const active = nowScope()

    if (!active || watch.active() || !ready()) return false
    request?.abort()
    const current = new AbortController()

    request = current
    scope = active
    choices = []
    target = null
    frame = { phase: 'choose', condition, ai: false }
    changed()
    const result = await Promise.all([
      run(join(core.root, 'skyberga-guard'), ['--watch-windows'], {
        signal: current.signal,
        timeout: 2_000,
        maxBuffer: 64_000,
      })
        .then(({ stdout }) => JSON.parse(stdout) as unknown)
        .catch(() => null),
      offer(active, current.signal).catch(() => null),
    ])

    if (request !== current || current.signal.aborted || !owns(active) || !frame) return false
    const blocked = [...systemApps, ...core.values().userApps.map(({ bundleId }) => bundleId)]

    if (Array.isArray(result[0]))
      choices = result[0]
        .filter(usableChoice)
        .filter(
          (item) =>
            !isOwnApp({ pid: item.appPid, bundleId: item.bundleId, name: item.appName }) &&
            !matchesProtectedApp(blocked, item) &&
            !isShellSurface(item as Sample),
        )
    const front = choices.filter(({ focused }) => focused)

    frame = {
      phase: 'choose',
      condition,
      ai: result[1]?.available === true && isWatchLine(condition),
      choices: choices.map((item, id) => ({
        id,
        app: clean(item.appName),
        title: clean(item.windowTitle),
      })),
      ...(front.length === 1 && { selected: choices.indexOf(front[0]!) }),
    }
    changed()

    return true
  }

  async function command(intent: WatchRequest) {
    if (intent.type === 'watchStop') {
      if (watch.active()) watch.stop()
      else clear()

      return
    }
    if (intent.type === 'watchAgain') {
      if (frame && !watch.active()) await pick(frame.condition)

      return
    }
    const grant = core.controller.grant()
    const confirmed = frame

    if (
      starting ||
      intent.type !== 'watchStart' ||
      !scope ||
      !owns(scope) ||
      !ready() ||
      watch.active() ||
      confirmed?.phase !== 'choose' ||
      grant?.mode !== 'background'
    )
      return
    const entry = choices[intent.id]
    const signal = core.controller.signalFor(grant)

    if (!entry || !signal || signal.aborted) return
    starting = true
    core.driver.holdProbe(true, 'watch')
    try {
      const chosen = await core.driver.probe(signal, entry)

      if (
        !chosen ||
        signal.aborted ||
        !ready() ||
        !scope ||
        !owns(scope) ||
        frame !== confirmed ||
        chosen.appPid !== entry.appPid ||
        chosen.windowId !== entry.windowId ||
        chosen.startTime !== entry.startTime ||
        chosen.bundleId !== entry.bundleId ||
        chosen.windowTitle.slice(0, 160) !== entry.windowTitle
      )
        return
      target = chosen
      frame = {
        ...confirmed,
        app: clean(chosen.appName),
        title: clean(chosen.windowTitle),
        choices: undefined,
      }
      watch.start(chosen, frame.condition, intent.minutes * 60_000)
    } finally {
      starting = false
      if (!watch.active()) core.driver.holdProbe(false, 'watch')
    }
  }

  function clear() {
    request?.abort()
    request = null
    scope = null
    choices = []
    target = null
    watch.clear()
  }

  return {
    ...watch,
    frame: () => frame,
    async text(input: string) {
      if (!allowed()) return false
      if (stopWords(input)) {
        await command({ type: 'watchStop' })

        return true
      }
      const condition = conditionOf(input)

      if (!condition) return false
      await pick(condition)

      return true
    },
    command,
    clear,
  }
}
