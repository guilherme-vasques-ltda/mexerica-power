// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { confirmReason } from './confirm-policy.ts'
import { redactAxLabel } from './decision-redaction.ts'
import { showsPage } from './recipient.ts'
import { matchesProtectedApp, systemApps } from './surface-policy.ts'
import type { AxSnapshot } from './ax-resolver.ts'

type Window = Pick<AxSnapshot, 'appName' | 'bundleId' | 'windowTitle' | 'windowFrame' | 'site'>
type Field = Pick<AxSnapshot['nodes'][number], 'role' | 'frame'>

export function documentText(raw: Record<string, unknown>, { role, frame }: Field, window: Window) {
  if (!frame || raw.enabled === false || !['AXTextArea', 'AXTextField'].includes(role)) return
  const bounds = window.windowFrame

  if (
    frame.x >= bounds.x + bounds.width ||
    frame.y >= bounds.y + bounds.height ||
    frame.x + frame.width <= bounds.x ||
    frame.y + frame.height <= bounds.y ||
    matchesProtectedApp(systemApps, window) ||
    (showsPage(window) && (!window.site || raw.in_web_content !== true))
  )
    return
  const names = [
    raw.title,
    raw.description,
    raw.placeholder,
    raw.automation_id,
    raw.label,
    window.windowTitle,
  ]
    .filter((name): name is string => typeof name === 'string')
    .map((name) => name.slice(0, 2048))

  if (confirmReason({ ...window, role, label: names, url: window.site })) return
  const value =
    raw.value ?? (role === 'AXTextArea' && !raw.title && !raw.description ? raw.label : null)

  if (typeof value !== 'string' || value === raw.placeholder) return
  const excerpt = value.slice(0, 2048)

  if (confirmReason({ role, label: excerpt })) return

  return redactAxLabel(excerpt)
}
