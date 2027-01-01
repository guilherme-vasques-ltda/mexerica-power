// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { isBrowserApp } from '../../../../mexerica/own-desktop.ts'
import { ordinaryPage, ordinaryWebDestination } from '../browser-page.ts'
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

export const sameWatchWindow = (a: Sample, b: Sample) =>
  a.windowId === b.windowId &&
  a.appPid === b.appPid &&
  a.startTime === b.startTime &&
  a.bundleId === b.bundleId

export function displayLines({ nodes, cut }: AxSnapshot): string[] | null {
  if (cut || nodes.some(({ role }) => /password|secure/i.test(role))) return null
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

  return lines.length ? lines : null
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
    const snapshot = await driver.snapshot({ grant, target: address }, cancel)
    const after = await admit()

    if (typeof after === 'string') return { kind: after }
    if (!snapshot) return { kind: 'unavailable' }
    if (snapshot.surfaceIdentity !== after.identity || before.identity !== after.identity)
      return { kind: 'unavailable' }

    return watchObservation(snapshot)
  }
}

export function watchObservation(snapshot: AxSnapshot): WatchRead {
  const lines = displayLines(snapshot)

  if (!lines) return { kind: 'unavailable' }
  const secret = snapshot.nodes.some(({ label, title, description }) =>
    [label, title, description].some((word) => word && (namesSecret(word) || tellsSecret(word))),
  )
  const place = openNames(snapshot).map(steady).join('\n')

  return { kind: 'text', lines, secret, place }
}
