// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { hasSurfaceIdentity } from './ax-resolver.ts'
import type { AxSnapshot } from './ax-resolver.ts'
import { driverFrame } from './geometry.ts'
import { readDisplayMessage } from './step-draft.ts'
import { documentText } from './document-text.ts'
import { showsPage } from './recipient.ts'
import { isOn } from './option-state.ts'
import { FIELDS } from './single-field.ts'
import { numbersShown } from './step-evidence.ts'
import { tabOf } from './step-tab.ts'
import { windowsPagePresentation } from './windows-ax.ts'
import type { MessageProbe } from './step-draft.ts'
import type { WindowAddress } from './safety-gate.ts'

export type Metadata = Pick<
  AxSnapshot,
  | 'frontmost'
  | 'displayId'
  | 'scale'
  | 'windowFrame'
  | 'windowTitle'
  | 'site'
  | 'appName'
  | 'surfaceIdentity'
  | 'bundleId'
> & { startTime?: string; stepTab?: string }

const object = (value: unknown) =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
const integer = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
const str = (v: unknown) => (typeof v === 'string' ? v : undefined)

export function decodeDriverAx(
  value: unknown,
  target: WindowAddress,
  metadata: Metadata,
  observedAt: number,
  probe?: MessageProbe,
  readFields = false,
  readWatch = false,
): AxSnapshot | null {
  const payload = object(value)
  const result = object(payload?.structuredContent) ?? payload

  if (
    !result ||
    !metadata.frontmost ||
    !hasSurfaceIdentity(metadata.surfaceIdentity) ||
    result.pid !== target.appPid ||
    result.window_id !== target.windowId ||
    typeof result.snapshot_id !== 'string' ||
    !/^[a-zA-Z0-9._:-]{1,128}$/.test(result.snapshot_id) ||
    !Array.isArray(result.elements) ||
    result.elements.length > 10_000 ||
    result.total_element_count !== result.elements.length
  )
    return null
  const snapshot = result.snapshot_id
  const edgePage =
    result.windowsRead === true && metadata.bundleId === 'msedge' && Boolean(metadata.site)
  const nodes: AxSnapshot['nodes'][number][] = []
  /** Finder adds the icons of the desktop to its windows, held by nothing there. */
  const outside = new Set<number>()

  for (const value of result.elements) {
    const node = object(value)

    if (
      !node ||
      !integer(node.element_index) ||
      !integer(node.depth) ||
      typeof node.role !== 'string'
    )
      return null
    const secure =
      node.role === 'AXSecureTextField' ||
      node.subrole === 'AXSecureTextField' ||
      node.role.toLowerCase().includes('password')

    if (integer(node.parent_index) ? outside.has(node.parent_index) : node.depth > 0) {
      // A password whose place is unknown still refuses the window.
      if (secure) return null
      outside.add(node.element_index)
      continue
    }
    const entry = {
      index: node.element_index,
      parent_index: integer(node.parent_index) ? node.parent_index : null,
      role: secure ? 'AXSecureTextField' : node.role,
      depth: node.depth,
      frame: driverFrame(node.frame),
    }

    const windowsChoice = edgePage && node.windowsChoice === true
    const windowsChoiceGroup = edgePage && node.windowsChoiceGroup === true
    const text =
      readFields &&
      !secure &&
      documentText(node, windowsChoiceGroup ? { ...entry, role: 'AXTextField' } : entry, metadata)
    const on =
      windowsChoice && typeof node.selected === 'boolean' ? node.selected : isOn(node.role, node)
    // Also when it holds the very words of its example: one left empty says no value.
    const { value: held } = node
    const filled =
      FIELDS.has(node.role) && (typeof held === 'string' ? !!held.trim() : typeof held === 'number')
    const notice = node.role === 'AXSheet' || /^AX(?:System)?Dialog$/u.test(str(node.subrole) ?? '')

    nodes.push(
      secure
        ? entry
        : {
            ...entry,
            ...(text && { text }),
            ...(on !== undefined && { on }),
            ...(windowsChoice && { windowsChoice: true as const }),
            ...(windowsChoiceGroup && { windowsChoiceGroup: true as const }),
            ...(!windowsChoice &&
              on !== undefined &&
              typeof node.selected === 'boolean' && { selected: node.selected }),
            ...(filled && { filled }),
            subrole: str(node.subrole),
            ...(notice && { notice }),
            // Keep the full private semantic fields for B4. Display and export apply their own limits.
            label: str(node.label),
            title: str(node.title),
            description: str(node.description),
            enabled:
              node.enabled !== false && (!windowsChoice || node.windowsChoiceVisible === true),
            automation_id: str(node.automation_id),
            element_token:
              node.element_token === snapshot + ':' + String(node.element_index)
                ? node.element_token
                : undefined,
          },
    )
  }
  const { frontmost, displayId, scale, windowFrame, windowTitle, appName, surfaceIdentity } =
    metadata
  const tab = tabOf(metadata)

  const page = showsPage(metadata)
  const numbers = page ? '' : numbersShown(result.observations)

  const state = {
    ...(numbers && { numbers }),
    ...windowsPagePresentation(result, nodes, { browser: page, hasSite: Boolean(metadata.site) }),
    ...(metadata.bundleId ? { bundleId: metadata.bundleId } : {}),
    ...(metadata.site && { site: metadata.site }),
    ...(tab && { tab }),
    frontmost,
    observedAt,
    surfaceIdentity,
    displayId,
    scale,
    windowFrame,
    windowTitle,
    appName,
    nodes,
    pid: target.appPid,
    window_id: target.windowId,
    snapshot_id: snapshot,
    ...((result.truncated === true || (readWatch && result.observations_truncated === true)) && {
      cut: true as const,
    }),
    ...(readWatch &&
      Array.isArray(result.observations) && { watchObservations: result.observations }),
  }

  if (probe) readDisplayMessage(state, result, probe)

  return state
}
