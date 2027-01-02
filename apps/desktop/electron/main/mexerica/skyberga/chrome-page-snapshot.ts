import { isRecord, opaque } from '../../../../shared/mexerica/chrome-wire-values.ts'
import { norm } from './named-alike.ts'

import type { AxSnapshot } from './ax-snapshot.ts'
import type { ChromePageClick, HumanPageAsk } from './chrome-page-ask.ts'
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
  const keyOf = (role: string, name: string) => `${role}\0${name}`
  const enabled = new Map<string, string | true | false>()
  const inPage = new Set<number>()
  const candidates = new Map<string, string>()
  const nativeByRef = new Map<string, string | null>()

  for (const control of controls) {
    if (
      !isRecord(control) ||
      control.enabled !== true ||
      typeof control.role !== 'string' ||
      typeof control.name !== 'string'
    )
      continue
    const key = keyOf(control.role, norm(control.name))

    enabled.set(key, enabled.has(key) ? false : opaque(control.ref) ? control.ref : true)
  }
  const nodes = snapshot.nodes.map((node) => {
    const { index, parent_index: parent, role, element_token: token } = node

    if (role === 'AXWebArea' || (parent !== null && inPage.has(parent))) inPage.add(index)
    const kinds = roles.get(role)

    if (!kinds || !inPage.has(index) || node.enabled === false) return node
    const name = norm(node.label ?? node.title ?? node.description ?? '')
    const matches = kinds
      .map((kind) => enabled.get(keyOf(kind, name)))
      .filter((match) => match !== undefined)

    if (!name || matches.length !== 1 || matches[0] === false) return { ...node, enabled: false }
    const ref = matches[0]

    if (token && typeof ref === 'string') {
      const previous = nativeByRef.get(ref)

      if (previous) candidates.delete(previous)
      if (previous === undefined) candidates.set(token, ref)
      nativeByRef.set(ref, previous === undefined ? token : null)
    }

    return node
  })

  return { snapshot: { ...snapshot, nodes }, candidates }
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
  const clicks = new WeakMap<
    AxSnapshot,
    {
      refs: ReadonlyMap<string, string>
      prepare: (ref: string, signal: AbortSignal) => Promise<ChromePageClick | null>
    }
  >()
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

      const read = withPageControls(observed, result.controls)

      if (result.prepareClick)
        clicks.set(read.snapshot, { refs: read.candidates, prepare: result.prepareClick })

      return read.snapshot
    },
    {
      readWhole: (target: WindowAddress | null) => native.readWhole(target),
      current,
      pageClick(this: void, snapshot: AxSnapshot, token: string, signal: AbortSignal) {
        const page = clicks.get(snapshot)

        if (!page) return undefined
        const ref = page.refs.get(token)

        return ref ? page.prepare(ref, signal) : null
      },
    },
  )
}
