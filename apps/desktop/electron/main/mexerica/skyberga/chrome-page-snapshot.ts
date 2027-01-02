import { isRecord } from '../../../../shared/mexerica/chrome-wire-values.ts'
import { norm } from './named-alike.ts'

import type { AxSnapshot } from './ax-snapshot.ts'
import type { HumanPageAsk } from './chrome-page-ask.ts'
import type { createChromePageHost } from './chrome-page-host.ts'
import type { driverReading } from './driver-reading.ts'
import type { probeSurface } from './surface-look.ts'
import type { CaptureSurface, WindowAddress } from './safety-gate.ts'
import type { SkybergaGrant } from '../../../../../../packages/skyberga/src/v1.4.ts'

type Snapshot = ReturnType<typeof driverReading>['snapshot']
type Read = Parameters<Snapshot>[0]
type PageRead = ReturnType<typeof createChromePageHost>['read']
type Choice = 'native' | 'chrome'
const SPAWNED_ON_CHROME = 'com.google.Chrome'

const roles = new Map([
  ['AXButton', ['button', 'submit', 'reset', 'summary']],
  ['AXLink', ['a', 'link']],
  ['AXCheckBox', ['checkbox', 'switch']],
  ['AXRadioButton', ['radio']],
  ['AXPopUpButton', ['select']],
  ['AXTextField', ['text', 'search', 'email', 'url', 'tel', 'number', 'textbox']],
  ['AXTextArea', ['textarea', 'textbox']],
])

function withPageControls(snapshot: AxSnapshot, controls: readonly unknown[]) {
  const enabled = controls.filter(
    (control) =>
      isRecord(control) &&
      control.enabled === true &&
      typeof control.role === 'string' &&
      typeof control.name === 'string',
  )
  const inPage = new Set<number>()

  return {
    ...snapshot,
    nodes: snapshot.nodes.map((node) => {
      const { index, parent_index: parent, role } = node

      if (role === 'AXWebArea' || (parent !== null && inPage.has(parent))) inPage.add(index)
      const kinds = roles.get(role)

      if (!kinds || !inPage.has(index) || node.enabled === false) return node
      const name = norm(node.label ?? node.title ?? node.description ?? '')
      const matches = enabled.filter(
        (control) =>
          isRecord(control) &&
          kinds.includes(String(control.role)) &&
          norm(String(control.name)) === name,
      )

      return name && matches.length === 1 ? node : { ...node, enabled: false }
    }),
  }
}

export function chromePageSnapshot(
  native: Snapshot,
  probe: ReturnType<typeof probeSurface>['read'],
  readPage: PageRead,
  connected: (grant: SkybergaGrant) => boolean,
  healthy: (grant: SkybergaGrant) => CaptureSurface | null,
  otherSite: () => void = () => {},
) {
  const chosen = new WeakMap<HumanPageAsk, Choice>()
  const warned = new WeakSet<HumanPageAsk>()
  const current = (grant: SkybergaGrant, byPerson: HumanPageAsk) =>
    chosen.get(byPerson) !== 'chrome' ||
    (connected(grant) &&
      grant.sessionId === byPerson.sessionId &&
      grant.generation === byPerson.generation &&
      grant.mode === 'act' &&
      !byPerson.signal.aborted)
  const sameWindow = (target: WindowAddress, found: CaptureSurface | null) =>
    found?.bundleId === SPAWNED_ON_CHROME &&
    found.appPid === target.appPid &&
    found.windowId === target.windowId

  return Object.assign(
    async (
      input: Read & { byPerson?: HumanPageAsk },
      signal: AbortSignal,
      message?: Parameters<Snapshot>[2],
    ) => {
      const { byPerson, grant, target } = input
      const readNative = () => native(input, signal, message)

      if (!byPerson || chosen.get(byPerson) === 'native') return readNative()
      if (!current(grant, byPerson)) return null
      if (!connected(grant)) return chosen.get(byPerson) === 'chrome' ? null : readNative()
      const allowed = () => !signal.aborted && sameWindow(target, healthy(grant))

      if (!allowed()) return chosen.get(byPerson) === 'chrome' ? null : readNative()
      let snapshot: AxSnapshot | null = null
      const result = await readPage(
        byPerson,
        grant,
        {
          async front(within) {
            const found = await probe(within)

            return allowed() && sameWindow(target, found) && found
              ? {
                  pid: found.appPid,
                  started: found.startTime,
                  windowId: found.windowId,
                  stepTab: found.stepTab ?? '',
                }
              : null
          },
          async read(_, within) {
            if (!allowed()) return null
            snapshot = await native(input, within, message)

            return snapshot
          },
        },
        allowed,
        signal,
      )

      if (result.status === 'unavailable') {
        if (chosen.get(byPerson) === 'chrome') return null
        chosen.set(byPerson, 'native')

        return readNative()
      }
      chosen.set(byPerson, 'chrome')
      if (result.status === 'other_site' && !warned.has(byPerson)) {
        warned.add(byPerson)
        otherSite()
      }
      const observed = snapshot as AxSnapshot | null

      if (
        result.status !== 'read' ||
        result.cut ||
        !observed ||
        !allowed() ||
        (observed.site && observed.site !== result.proof.origin)
      )
        return null

      return withPageControls(observed, result.controls)
    },
    { readWhole: (target: WindowAddress | null) => native.readWhole(target), current },
  )
}
