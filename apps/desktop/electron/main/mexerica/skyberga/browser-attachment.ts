// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { isBrowserStartOrigin } from '../../../../../../packages/skyberga/src/v1.3.ts'
import type { ActionIntent, BrowserBinding } from '../../../../../../packages/skyberga/src/v1.3.ts'
import type { CuaToolResult } from '../../local-runtime/cua-host.ts'
import { controlIdentityOf } from './control-identity.ts'
import type { ControlIdentity } from './control-identity.ts'

export type Attachment = { pid: number; windowId: number; method: 'exact'; browser: BrowserBinding }
type Row = Record<string, unknown>
const record = (v: unknown): v is Row => typeof v === 'object' && v !== null && !Array.isArray(v)
const id = (v: unknown): v is string => typeof v === 'string' && /^[a-zA-Z0-9._:-]{1,128}$/.test(v)

// The direct MCP transport may carry JSON as structured content or as a text part.
export function driverRecord(reply: CuaToolResult): Row | null {
  if (!reply || reply.isError || reply.uncertainExecution) return null
  const structured: unknown = Reflect.get(reply, 'structuredContent')

  if (structured !== undefined) return record(structured) ? structured : null
  if (!Array.isArray(reply.content)) return null
  const part = reply.content[0]

  if (
    reply.content.length !== 1 ||
    !record(part) ||
    part.type !== 'text' ||
    typeof part.text !== 'string'
  )
    return null
  try {
    const value: unknown = JSON.parse(part.text)

    return record(value) ? value : null
  } catch {
    return null
  }
}

// PID and window ID are the exact inputs of this bind on the supervised driver.
// Never infer a tab from a title, an index or a renderer-provided identifier.
export function exactAttachment(
  pid: number,
  windowId: number,
  origin: string,
  value: unknown,
  initial = false,
): Attachment | null {
  if (
    !Number.isSafeInteger(pid) ||
    pid <= 1 ||
    !Number.isSafeInteger(windowId) ||
    windowId <= 0 ||
    !record(value) ||
    value.status !== 'ok' ||
    value.mode !== 'bind' ||
    value.binding_quality !== 'exact' ||
    value.binding_route !== 'native_cdp_window' ||
    value.endpoint_access_class !== 'driver_owned' ||
    value.endpoint_transport !== 'dev_tools_active_port' ||
    (value.pid !== undefined && value.pid !== pid) ||
    (value.window_id !== undefined && value.window_id !== windowId) ||
    !id(value.target_id) ||
    typeof value.mutation_allowed !== 'boolean' ||
    !Array.isArray(value.tabs) ||
    value.tabs.length !== 1
  )
    return null
  const tab: unknown = value.tabs[0]

  if (!record(tab) || !id(tab.tab_id) || tab.active !== true || typeof tab.url !== 'string')
    return null
  try {
    const url = new URL(tab.url)

    if (
      tab.url === 'about:blank'
        ? !initial || !value.mutation_allowed || !isBrowserStartOrigin(origin)
        : !['http:', 'https:'].includes(url.protocol) ||
          url.username ||
          url.password ||
          url.origin !== origin ||
          url.href !== tab.url
    )
      return null

    return {
      pid,
      windowId,
      method: 'exact',
      browser: {
        target_id: value.target_id,
        tab_id: tab.tab_id,
        origin,
        url: tab.url,
        mutation_allowed: value.mutation_allowed,
        profile: { authenticated: false },
      },
    }
  } catch {
    return null
  }
}

export function samePage(value: unknown, b: BrowserBinding): value is Row {
  return (
    record(value) &&
    value.status === 'ok' &&
    value.mode === 'snapshot' &&
    value.target_id === b.target_id &&
    value.tab_id === b.tab_id &&
    record(value.page) &&
    value.page.url === b.url
  )
}

const roles: Record<string, string> = {
  AXButton: 'button',
  AXLink: 'link',
  AXCheckBox: 'checkbox',
  AXTextField: 'textbox',
  AXTextArea: 'textbox',
}

export function semanticRef(value: unknown, intent: ActionIntent, control?: ControlIdentity) {
  if (
    !control ||
    !intent.browser ||
    !samePage(value, intent.browser) ||
    !Array.isArray(value.refs) ||
    !record(value.snapshot) ||
    value.snapshot.format !== 'semantic_v2' ||
    value.snapshot.complete !== true
  )
    return
  const role = roles[intent.target.semantic.role]
  const action = intent.action === 'browser_type' ? 'type' : 'click'
  const matches = (value.refs as unknown[]).filter((ref): ref is Row => {
    if (!record(ref) || !role || ref.role !== role || !ref.name || typeof ref.name !== 'string')
      return false
    const hash = controlIdentityOf({ label: ref.name }).label

    return hash !== null && (control.label ?? control.title) === hash
  })
  const hit = matches[0]

  if (
    matches.length !== 1 ||
    hit.frame !== 'main' ||
    hit.visibility !== 'in_viewport' ||
    !Array.isArray(hit.actions) ||
    !hit.actions.includes(action) ||
    !record(hit.states) ||
    hit.states.disabled ||
    hit.states.protected ||
    hit.states.password ||
    (action === 'type' && hit.states.editable !== 'plaintext') ||
    typeof hit.ref !== 'string' ||
    !/^p\d+:\d+$/.test(hit.ref)
  )
    return

  return hit.ref
}
