// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// What the Bot is told of the window in front: names of controls, never values, passwords or pixels.
import { createHash } from 'node:crypto'

import { redactAxLabel } from './decision-client.ts'
import { openNames, showsPage } from './recipient.ts'
import { redactKeepingReceipt } from './receipt-number.ts'

import type { AxSnapshot } from './ax-resolver.ts'
import type { SurfaceIdentity } from './safety-gate.ts'

const MAX_CONTROLS = 150
const FIELDS = new Set(['AXTextField', 'AXTextArea', 'AXComboBox', 'AXSearchField'])

export type WindowView = {
  app: string
  title: string
  controls: { role: string; label: string }[]
  /** More controls than fit here. */
  more: boolean
}

/** One window as it was at one moment. `content` tells two conversations of one window apart. */
export type Sight = {
  screen: WindowView
  window: StepWindow
  content: string
  pageContent: string | null
  /** The content that typing leaves as it is: no fields, and no buttons, which often follow them. */
  around: string
  /** Who or what is open, as the window itself says. Compared here, never sent. */
  names: string[]
  sentItems: string[]
  /** A page of a browser is open, not a program. */
  page: boolean
}

export type StepWindow = SurfaceIdentity & { bundleId?: string; windowTitle?: string }

const FOLLOWS_TYPING = /Button$|^AXImage$|^AXMenuItem$/

/** Whether a node is inside a field: what was typed shows there too. */
function insideField({ nodes }: AxSnapshot) {
  const byIndex = new Map(nodes.map((node) => [node.index, node]))

  return (parent: number | null) => {
    for (let at = parent, depth = 0; at !== null && depth < 64; depth++) {
      const node = byIndex.get(at)

      if (!node) return false
      if (FIELDS.has(node.role) || node.role === 'AXSecureTextField') return true
      at = node.parent_index
    }

    return false
  }
}

/** Every text of the window, digits too: another order number is another conversation. */
const contentOf = ({ nodes, windowTitle }: Pick<AxSnapshot, 'nodes' | 'windowTitle'>) =>
  createHash('sha256')
    .update(
      JSON.stringify([
        windowTitle,
        nodes.map(({ role, label, title, description }) => [role, label, title, description]),
      ]),
    )
    .digest('hex')

/** The same content as `Sight.content`, only of this window. */
export const placeOf = (snapshot: AxSnapshot) =>
  [snapshot.pid, snapshot.window_id, snapshot.surfaceIdentity, contentOf(snapshot)].join(':')

function pageContent(snapshot: AxSnapshot) {
  if (!showsPage(snapshot) || !snapshot.nodes.some(({ role }) => role === 'AXWebArea')) return null
  const chrome = new Set<number>()
  const nodes = snapshot.nodes.filter(({ index, role, parent_index }) => {
    if (
      role === 'AXToolbar' ||
      role === 'AXMenuBar' ||
      (parent_index !== null && chrome.has(parent_index))
    ) {
      chrome.add(index)

      return false
    }

    return true
  })

  return contentOf({ ...snapshot, nodes })
}

export function sightOf(snapshot: AxSnapshot): Sight {
  const typed = insideField(snapshot)
  const nodes = snapshot.nodes.filter(
    ({ role, parent_index }) =>
      !FIELDS.has(role) && !FOLLOWS_TYPING.test(role) && !typed(parent_index),
  )

  return {
    screen: windowView(snapshot),
    window: {
      appPid: snapshot.pid,
      windowId: snapshot.window_id,
      identity: snapshot.surfaceIdentity,
      bundleId: snapshot.bundleId,
      windowTitle: snapshot.windowTitle,
    },
    content: placeOf(snapshot),
    pageContent: pageContent(snapshot),
    around: contentOf({ ...snapshot, nodes }),
    names: openNames(snapshot),
    sentItems: snapshot.nodes.flatMap(({ role, label, title, description, parent_index }) => {
      if ((role !== 'AXStaticText' && role !== 'AXButton') || typed(parent_index)) return []
      const text = /^(?:sent|enviad[oa]): (.+)$/iu.exec(label || title || description || '')?.[1]

      return text ? [createHash('sha256').update(text).digest('hex')] : []
    }),
    page: showsPage(snapshot),
  }
}

export function windowView(snapshot: AxSnapshot): WindowView {
  const typed = insideField(snapshot)
  let above = ''
  const controls = snapshot.nodes.flatMap((node) => {
    const { role, label, title, description, enabled, parent_index } = node

    if (role === 'AXSecureTextField' || enabled === false || typed(parent_index)) return []
    // The driver gives a field with no name what was typed in it as its label.
    const text = (FIELDS.has(role) ? '' : label) || title || description || ''
    const name = redactKeepingReceipt(text, above)

    above = text

    return name || FIELDS.has(role) ? [{ role, label: name }] : []
  })

  return {
    app: redactAxLabel(snapshot.appName),
    title: redactAxLabel(snapshot.windowTitle),
    controls: controls.slice(0, MAX_CONTROLS),
    more: controls.length > MAX_CONTROLS,
  }
}
