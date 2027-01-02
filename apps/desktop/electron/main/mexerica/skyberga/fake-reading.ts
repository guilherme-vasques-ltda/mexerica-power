// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// What a reading of one window of the small Mac in fake-mac.ts says, as the driver would.
import { readDisplayMessage } from './step-draft.ts'

import type { AxSnapshot } from './ax-resolver.ts'
import type { FakeMac, FakeWindow } from './fake-mac.ts'
import type { DriverResult } from './observation.ts'

export function fakeReceipt(tool: string, silent: boolean): DriverResult {
  const changes = tool === 'type_text' || tool === 'expand'
  const verified = changes && !silent
  const changed = tool === 'expand' ? 'state_changed' : 'value_changed'

  return {
    verification: verified ? 'verified' : 'unknown',
    evidence: {
      verified,
      via: changes ? 'ax-value' : 'ax-press',
      observedSummary: verified ? changed : 'no_change',
    },
  }
}

const frame = { x: 0, y: 0, width: 800, height: 600 }

export const display = { frontmost: true, displayId: 'display', scale: 2, windowFrame: frame }

const depthOf = (controls: FakeWindow['controls'], inside: number | undefined): number =>
  inside === undefined ? 0 : 1 + depthOf(controls, controls[inside]?.inside)

export function fakeReading(window: FakeWindow, id: string, whole = false): AxSnapshot {
  const { short = window.controls.length } = window
  const controls = whole ? window.controls : window.controls.slice(0, short)
  const cut = whole ? window.cut : (window.cut || short < window.controls.length) && 'start'

  return {
    snapshot_id: id,
    observedAt: performance.now(),
    pid: window.pid,
    window_id: window.id,
    ...display,
    surfaceIdentity: 'window-' + String(window.id) + ':' + window.title,
    appName: window.app,
    bundleId: window.bundle,
    windowTitle: window.title,
    site: window.site,
    ...(window.tab && { tab: window.tab }),
    ...(cut && { cut }),
    nodes: controls.map(({ label, title, value, inside, row, frame, ...facts }, index) => ({
      ...facts,
      index,
      parent_index: inside ?? null,
      depth: depthOf(controls, inside),
      // As the driver does: a field with no name of its own gets what was typed in it.
      label: label ?? value,
      ...(value && { filled: true as const }),
      // As the driver does: every option says whether it is selected, and a plain one is not.
      ...(facts.on !== undefined && !('selected' in facts) && { selected: false }),
      title: title ?? (facts.role.startsWith('AXText') ? label : undefined),
      frame: frame ?? { x: 10, y: 10 + (row ?? index) * 30, width: 200, height: 20 },
      element_token: id + ':' + String(index),
    })),
  }
}

type Asked = { id: string; whole: boolean; probe?: Parameters<typeof readDisplayMessage>[2] }

/** One reading asked of that Mac, counted when it is a whole one, with the message looked for. */
export function fakeRead(mac: FakeMac, window: FakeWindow, { id, whole, probe }: Asked) {
  if (whole) mac.whole++
  const state = fakeReading(window, id, whole)

  if (probe && mac.displayed) readDisplayMessage(state, { observations: mac.displayed() }, probe)

  return state
}
