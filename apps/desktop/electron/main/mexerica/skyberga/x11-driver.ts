// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { driverRecord } from './browser-attachment.ts'
import { isFreshGeometry } from './geometry.ts'

import type { CuaHost } from '../../local-runtime/cua-host.ts'
import type { createActionRunner } from './action-runner.ts'
import type { DriverResult } from './observation.ts'

type Row = Record<string, unknown>
type Prepare = Parameters<typeof createActionRunner>[0]['prepare']
type Driver = Pick<CuaHost, 'child' | 'run'>
type Call = { tool: string; args: Row }

const roles: Record<string, string> = {
  'push button': 'AXButton',
  'toggle button': 'AXButton',
  'check box': 'AXCheckBox',
  'radio button': 'AXRadioButton',
  'combo box': 'AXComboBox',
  'page tab': 'AXTab',
  'page tab list': 'AXTabGroup',
  'menu item': 'AXMenuItem',
  'menu bar': 'AXMenuBar',
  'document web': 'AXWebArea',
  'document text': 'AXTextArea',
  'list item': 'AXRow',
  'table row': 'AXRow',
  'tool bar': 'AXToolbar',
  text: 'AXTextField',
  entry: 'AXTextField',
  label: 'AXStaticText',
  static: 'AXStaticText',
  heading: 'AXHeading',
  link: 'AXLink',
  list: 'AXList',
  menu: 'AXMenu',
  table: 'AXTable',
  tree: 'AXOutline',
  slider: 'AXSlider',
}

function control(value: unknown) {
  if (!value || typeof value !== 'object') return value
  const node = value as Row

  if (typeof node.role !== 'string') return value
  const name = node.role.toLowerCase()
  const depth = node.parent_index === undefined ? 0 : node.depth

  if (node.is_password === true || name.includes('password'))
    return {
      role: 'AXSecureTextField',
      depth,
      element_index: node.element_index,
      parent_index: node.parent_index,
      frame: node.frame,
    }

  return { ...node, depth, role: Object.hasOwn(roles, name) ? roles[name] : 'AXGroup' }
}

export function x11Ax(window: Row | null) {
  if (!window || !Array.isArray(window.elements)) return null

  return {
    ...window,
    elements: window.elements.map(control),
    observations: Array.isArray(window.observations) ? window.observations.map(control) : [],
  }
}

function receipt(tool: string, result: Row): DriverResult {
  const via = tool === 'type_text' ? 'ax-value' : tool === 'click' ? 'ax-press' : 'pid-events'

  // It reads the cell back itself and says so.
  if (tool === 'set_value' && result.effect === 'confirmed' && result.verified === true)
    return {
      verification: 'verified',
      evidence: { via, verified: true, observedSummary: 'value_changed' },
    }

  if (
    tool === 'type_text' &&
    result.effect === 'confirmed' &&
    Array.isArray(result.evidence) &&
    result.evidence.some((entry) => entry?.kind === 'value_readback')
  )
    return {
      verification: 'verified',
      evidence: { via, verified: true, observedSummary: 'value_changed' },
    }

  return {
    verification: 'unknown',
    evidence: { via, verified: false, observedSummary: 'unconfirmed' },
  }
}

/** One action by the engine itself, on the control it numbered in its own reading. */
export function engineAction(
  driver: Driver | undefined,
  call: Call,
  signal: AbortSignal,
  expiresAt: number,
): Awaited<ReturnType<Prepare>> {
  if (!driver || signal.aborted || !isFreshGeometry(expiresAt, performance.now())) return null
  const { tool, args } = call

  if (typeof args.session !== 'string' || typeof args.element_token !== 'string') return null
  const session = args.session
  let result: DriverResult = 'not_dispatched'
  let used = false

  return {
    child: driver.child,
    discard: () => {},
    async write(allowed) {
      if (used) return result
      used = true
      let sent = false
      const response = await driver.run(
        {
          session,
          turn: session,
          tool,
          arguments: { ...args, ...(tool !== 'set_value' && { delivery_mode: 'background' }) },
        },
        signal,
        async () => false,
        () => {
          sent = !signal.aborted && allowed() && isFreshGeometry(expiresAt, performance.now())

          return sent
        },
      )

      const record = driverRecord(response)

      if (sent && record?.effect !== 'refused') result = record ? receipt(tool, record) : 'unknown'

      return result
    },
    verify: async () => result,
  }
}
