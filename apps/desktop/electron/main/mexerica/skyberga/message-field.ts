// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { confirmReason } from './confirm-policy.ts'
import { showsPage } from './recipient.ts'
import type { AxSnapshot, Node } from './ax-snapshot.ts'
import type { ControlIdentity } from './control-identity.ts'

export function wholeMessageField(window: AxSnapshot, field: Node, identity: ControlIdentity) {
  return (
    !window.cut &&
    !!window.tab &&
    showsPage(window) &&
    field.role !== 'AXComboBox' &&
    Object.values(identity).some(Boolean) &&
    !window.nodes.some((node) => node.role === 'AXSecureTextField') &&
    !confirmReason({
      ...window,
      role: field.role,
      url: window.site,
      label: [
        field.label ?? '',
        field.title ?? '',
        field.description ?? '',
        field.automation_id ?? '',
      ],
    })
  )
}
