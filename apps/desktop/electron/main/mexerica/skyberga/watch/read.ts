// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { isBrowserApp } from '../../../../mexerica/own-desktop.ts'
import { ordinaryPage, ordinaryWebDestination } from '../browser-page.ts'
import { redactAxLabel } from '../decision-redaction.ts'
import { namesSecret } from '../saved/secrets.ts'
import { tellsSecret } from '../saved/told-secret.ts'
import { openNames } from '../window-names.ts'

import type { AxSnapshot } from '../ax-resolver.ts'
import type { createDesktopSession } from '../desktop-session.ts'
import type { Sample } from '../surface-look.ts'
import type { WatchRead } from './watch.ts'

type Session = NonNullable<ReturnType<typeof createDesktopSession>>
type ReadSession = Pick<Session, 'appsAllowed' | 'screenAllowed'> & {
  controller: Pick<Session['controller'], 'grant' | 'signalFor'>
  driver: Pick<Session['driver'], 'probe' | 'snapshot'>
  runtime: Pick<Session['runtime'], 'checkCapture'>
}

const DISPLAY = new Set(['AXStaticText', 'AXHeading'])
const INPUT = /field|password|secure|textentry|textarea|combobox/i
const READ_LIMIT = 96
const LINE_LIMIT = 256
const steady = (title: string) => title.normalize('NFKC').replace(/\p{Nd}+/gu, '#')

export function confirmsWatchLines(
  reply: Extract<WatchRead, { kind: 'text' }>,
  evidence: string[],
) {
  return evidence.every(
    (line) =>
      reply.lines.some((raw) => redactAxLabel(raw) === line) &&
      !reply.localOnly?.some((raw) => redactAxLabel(raw) === line),
  )
}

type WatchAddress = Pick<Sample, 'windowId' | 'appPid' | 'startTime' | 'bundleId'>

export const sameWatchWindow = (a: WatchAddress, b: WatchAddress) =>
  a.windowId === b.windowId &&
  a.appPid === b.appPid &&
  a.startTime === b.startTime &&
  a.bundleId === b.bundleId

function displayLines({ nodes }: AxSnapshot): string[] | null {
  const excluded = new Set<number>()
  const lines: string[] = []

  for (const { index, parent_index, role, label, title, description } of nodes) {
    if (INPUT.test(role) || (parent_index !== null && excluded.has(parent_index))) {
      excluded.add(index)
      continue
    }
    if (!DISPLAY.has(role)) continue
    const text = (label || title || description)?.trim()

    if (!text || text.length > LINE_LIMIT) continue
    lines.push(text)
    if (lines.length > READ_LIMIT) return null
  }

  return lines
}

export function watchReader(
  core: ReadSession,
  busy: () => boolean,
  closed: (target: Sample, signal: AbortSignal) => Promise<boolean>,
) {
  return async (target: Sample, signal: AbortSignal): Promise<WatchRead> => {
    const { controller, driver, runtime } = core
    const grant = controller.grant()
    const session = grant && controller.signalFor(grant)
    const address = { appPid: target.appPid, windowId: target.windowId }
    const browser = isBrowserApp({ bundleId: target.bundleId, name: target.appName })
    const page = browser ? ordinaryPage(target.pages) : null

    if (!grant || !session || grant.mode !== 'background') return { kind: 'unavailable' }
    const cancel = AbortSignal.any([signal, session])
    const ready = () => !cancel.aborted && core.screenAllowed() && core.appsAllowed()

    const admit = async () => {
      if (!ready()) return 'unavailable' as const
      if (busy()) return 'busy' as const
      const current = await driver.probe(cancel, address)

      if (!ready()) return 'unavailable' as const
      if (busy()) return 'busy' as const
      if (!current)
        return (await closed(target, cancel)) && ready()
          ? ('closed' as const)
          : ('unavailable' as const)
      if (!sameWatchWindow(target, current)) return 'closed' as const
      if (steady(target.windowTitle) !== steady(current.windowTitle)) return 'unavailable' as const
      if (
        browser &&
        (!page ||
          !ordinaryWebDestination(page) ||
          !target.stepTab ||
          target.stepTab !== current.stepTab ||
          page !== ordinaryPage(current.pages) ||
          !current.focused)
      )
        return 'unavailable' as const
      const gate = runtime.checkCapture(grant, current, true)

      if (gate.kind === 'allowed') return current

      return gate.kind === 'busy_human' && !current.focused
        ? ('busy' as const)
        : ('unavailable' as const)
    }

    const before = await admit()

    if (typeof before === 'string') return { kind: before }
    const snapshot = await driver.snapshot({ grant, target: address, readWatch: true }, cancel)
    const after = await admit()

    if (typeof after === 'string') return { kind: after }
    if (!snapshot) return { kind: 'unavailable' }
    if (snapshot.surfaceIdentity !== after.identity || before.identity !== after.identity)
      return { kind: 'unavailable' }

    return watchObservation(snapshot)
  }
}

export function watchObservation(snapshot: AxSnapshot): WatchRead {
  if (snapshot.cut || snapshot.nodes.some(({ role }) => /password|secure/i.test(role)))
    return { kind: 'unavailable' }
  const lines = displayLines(snapshot)

  if (!lines) return { kind: 'unavailable' }
  const localOnly: string[] = []
  const nodes = new Map(snapshot.nodes.map((node) => [node.index, node]))
  const recognized = (parent: unknown, depth: unknown) => {
    if (typeof depth !== 'number' || !Number.isInteger(depth) || depth < 1 || depth > 64)
      return false
    for (let level = depth - 1; level >= 0; level--) {
      const node = typeof parent === 'number' ? nodes.get(parent) : undefined

      if (!node || node.depth !== level || INPUT.test(node.role)) return false
      if (level === 0) return node.role === 'AXWindow' && node.parent_index === null
      parent = node.parent_index
    }

    return false
  }
  const secretWord = (word: unknown) =>
    typeof word === 'string' && (namesSecret(word) || tellsSecret(word))
  let secret = snapshot.nodes.some(({ label, title, description }) =>
    [label, title, description].some(secretWord),
  )

  for (const row of snapshot.watchObservations ?? []) {
    if (!row || typeof row !== 'object') continue
    const { role, subrole, title, description, label, value, parent_index, depth } = row as Record<
      string,
      unknown
    >

    if (typeof role !== 'string') continue
    if ([role, subrole].some((name) => typeof name === 'string' && /password|secure/i.test(name)))
      return { kind: 'unavailable' }
    if (role === 'AXHeading' || [label, value, title, description].some(secretWord)) secret = true
    if (!DISPLAY.has(role) || !recognized(parent_index, depth)) continue
    const text =
      (typeof label === 'string' && label.trim()) || (typeof value === 'string' && value.trim())

    if (text && text.length <= LINE_LIMIT) localOnly.push(text)
    if (lines.length + localOnly.length > READ_LIMIT) return { kind: 'unavailable' }
  }
  if (!lines.length && !localOnly.length) return { kind: 'unavailable' }
  const place = openNames(snapshot).map(steady).join('\n')

  return {
    kind: 'text',
    lines: lines.concat(localOnly),
    secret,
    place,
    ...(localOnly.length && { localOnly }),
  }
}
