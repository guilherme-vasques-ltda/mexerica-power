// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// What the Bot is told of the window in front: names of controls, never values, passwords or pixels.
import { redactAxLabel } from './decision-client.ts'

import type { AxSnapshot } from './ax-resolver.ts'

const MAX_CONTROLS = 150
const NAMELESS = new Set(['AXTextField', 'AXTextArea', 'AXComboBox', 'AXSearchField'])

export type WindowView = {
  app: string
  title: string
  controls: { role: string; label: string }[]
  /** More controls than fit here. */
  more: boolean
}

export function windowView(snapshot: AxSnapshot): WindowView {
  const controls = snapshot.nodes.flatMap(({ role, label, title, description, enabled }) => {
    if (role === 'AXSecureTextField' || enabled === false) return []
    const name = redactAxLabel(label || title || description || '')

    return name || NAMELESS.has(role) ? [{ role, label: name }] : []
  })

  return {
    app: redactAxLabel(snapshot.appName),
    title: redactAxLabel(snapshot.windowTitle),
    controls: controls.slice(0, MAX_CONTROLS),
    more: controls.length > MAX_CONTROLS,
  }
}
