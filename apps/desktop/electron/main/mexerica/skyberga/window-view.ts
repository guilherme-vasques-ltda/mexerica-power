// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { createHash } from 'node:crypto'

import { redactAxLabel } from './decision-client.ts'
import { ordinaryOrigin } from './browser-page.ts'
import { numbersOf } from './numbered.ts'
import { openNames } from './window-names.ts'
import { withoutBrowserChanges } from './browser-content.ts'
import { showsPage } from './recipient.ts'
import { FIELDS, singleField } from './single-field.ts'
import { redactKeepingReceipt } from './receipt-number.ts'
import { expectedDraft, messageItems } from './step-draft.ts'
import { isTextEditSaveSheet } from './save-desktop.ts'

import type { AxSnapshot } from './ax-resolver.ts'
import type { SurfaceIdentity } from './safety-gate.ts'
import type { MessageProbe } from './step-draft.ts'
import type { WorkStep } from './work-step.ts'

const MAX_CONTROLS = 400

export type WindowView = {
  app: string
  title: string
  controls: { n?: number; role: string; label: string; on?: boolean; text?: string }[]
  /** An editor that opened over the window and is open still: what it holds may not be kept. */
  editorOpen?: true
  pageText?: string[]
  pageTextMore?: true
  /** More controls than fit here. */
  more: boolean
  /** The window is too long to be read whole. */
  cut?: true
}

/** One window as it was at one moment. `content` tells two conversations of one window apart. */
export type Sight = {
  screen: WindowView
  window: StepWindow
  content: string
  saveSheet?: true
  /** A long page of which this reading has only the start. */
  longer?: true
  /** On such a page of Safari, its content with the browser's own buttons unnamed. */
  unnamedButtons?: string
  pageContent: string | null
  /** Every text of the page itself, without the menus and buttons of the browser. Never sent. */
  pageTexts?: string[]
  /** The names on the tabs of the browser, as many times as each is there. Never sent. */
  tabNames?: string[]
  scrollTo?: (step: WorkStep) => 'up' | 'down' | undefined
  pair?: string
  /** The controls of `screen` that have a number, by it. Never sent. */
  places?: ReturnType<typeof numbersOf>['places']
  /** Every control of a role by its name, also past what `screen` holds. Never sent. */
  named?: (role: string) => string[]
  /** The fields of the page, when it was read to its end. Never sent. */
  pageFields?: { role: string; label: string }[]
  /** A field of the browser itself, outside the page. */
  own?: (step: WorkStep) => boolean
  /** The content that typing leaves as it is: no fields, and no buttons, which often follow them. */
  around: string
  /** The tabs of a browser: the same form may be open in another one, about someone else. */
  tabs?: string
  /** The helper's number for the tab and address in front. Compared here, never sent. */
  tab?: string
  /** Whether fields still show what was typed, read under the grant that wrote them. */
  holds?: (fields: readonly WorkStep[], generation: number) => Promise<boolean>
  /** Who or what is open, as the window itself says. Compared here, never sent. */
  names: string[]
  sentItems: ReturnType<typeof messageItems>
  draft?: (action: Parameters<typeof expectedDraft>[1]) => ReturnType<typeof expectedDraft>
  /** A page of a browser is open, not a program. */
  page: boolean
}

export type StepWindow = SurfaceIdentity &
  Pick<AxSnapshot, 'bundleId' | 'site'> & {
    windowTitle?: string
  }

/** The same window, whatever its title says now. */
export const sameWindow = (a: SurfaceIdentity, b: SurfaceIdentity) =>
  a.appPid === b.appPid && a.windowId === b.windowId

export const atWindow = (window: StepWindow | null) => window && { window, content: null }

export const stillThere = (
  snapshot: AxSnapshot,
  front: { windowId: number; windowTitle?: string; pages?: unknown } | null | undefined,
) =>
  typeof snapshot.windowTitle === 'string' &&
  front?.windowId === snapshot.window_id &&
  front.windowTitle === snapshot.windowTitle &&
  (!snapshot.site || snapshot.site === ordinaryOrigin(front.pages))

const TAB = /^AX(?:RadioButton|TabButton)$/
const FOLLOWS_TYPING = /Button$|^AXImage$|^AXMenuItem$/

/** Whether a node is inside a field: what was typed shows there too. */
function insideField({ nodes }: AxSnapshot, editing?: AxSnapshot['windowsEditing']) {
  const byIndex = new Map(nodes.map((node) => [node.index, node]))

  return (parent: number | null, visible?: number) => {
    for (let at = parent, depth = 0; at !== null && depth < 64; depth++) {
      const node = byIndex.get(at)

      if (!node) return false
      if (FIELDS.has(node.role) || node.role === 'AXSecureTextField') return true
      if (editing?.writable.has(at) && !editing.namedChoices.has(visible ?? -1)) return true
      at = node.parent_index
    }

    return false
  }
}

/** Every text of the window, digits too: another order number is another conversation. */
const contentOf = ({
  nodes,
  windowTitle,
  site,
}: Pick<AxSnapshot, 'nodes' | 'windowTitle' | 'site'>) =>
  createHash('sha256')
    .update(
      JSON.stringify([
        windowTitle,
        site,
        nodes.map(({ role, label, title, description }) => [role, label, title, description]),
      ]),
    )
    .digest('hex')

/** The same content as `Sight.content`, only of this window. */
export const placeOf = (snapshot: AxSnapshot, saveSheet = isTextEditSaveSheet(snapshot)) =>
  [
    snapshot.pid,
    snapshot.window_id,
    snapshot.surfaceIdentity,
    contentOf(withoutBrowserChanges(snapshot)),
    ...(saveSheet ? ['save-sheet'] : []),
  ].join(':')

function pageContent(snapshot: AxSnapshot, inside: ReturnType<typeof insideField>) {
  if (!showsPage(snapshot) || !snapshot.nodes.some(({ role }) => role === 'AXWebArea'))
    return { pageContent: null }
  const area = new Set<number>()
  const nodes = snapshot.nodes.filter(({ index, role, parent_index }) => {
    if (role !== 'AXWebArea' && (parent_index === null || !area.has(parent_index))) return false
    area.add(index)

    return !FOLLOWS_TYPING.test(role) || !inside(parent_index)
  })

  const called = ({ role: wanted, redactedLabel }: NonNullable<WorkStep['selector']>) =>
    snapshot.nodes.filter(
      ({ role, title, label, description }) =>
        role === wanted && [title, label, description].includes(redactedLabel),
    )

  return {
    // Cut short, an error further down was never seen.
    ...(!snapshot.cut && {
      pageTexts: nodes.flatMap(({ index, parent_index, title, label, description, role }) =>
        area.has(index) && !FIELDS.has(role) && !inside(parent_index)
          ? label || title || description || []
          : [],
      ),
    }),
    tabNames: snapshot.nodes
      .filter(({ role, index }) => TAB.test(role) && !area.has(index))
      .map(({ title, label, description }) => title || label || description || ''),
    own({ selector }: WorkStep) {
      const matches = selector?.redactedLabel ? called(selector) : []

      return matches.length > 0 && matches.every(({ index }) => !area.has(index))
    },
    scrollTo({ selector, step, ends }: WorkStep) {
      if (!snapshot.site || !selector?.redactedLabel || !snapshot.frontmost) return
      if (step?.action !== 'type_text' && !(step?.action === 'click' && ends === 'send')) return
      const matches = called(selector)
      const [target] = matches

      if (
        matches.length !== 1 ||
        !target?.frame ||
        !area.has(target.index) ||
        target.enabled === false
      )
        return
      const { y, height } = snapshot.windowFrame
      const field = target.frame

      if (field.height > height) return
      if (field.y < y) return 'up' as const
      if (field.y + field.height > y + height) return 'down' as const
    },
    pageContent: nodes.some(({ role }) => FIELDS.has(role))
      ? contentOf({ ...snapshot, nodes })
      : null,
    pair: snapshot.site ? singleField(nodes, snapshot.windowTitle) : undefined,
  }
}

/** A page still loading renames a button of Safari. Those outside the page stay, without names. */
function unnameBrowserButtons(snapshot: AxSnapshot) {
  const area = new Set<number>()
  const nodes = snapshot.nodes.map((node) => {
    const inside = node.role === 'AXWebArea' || area.has(node.parent_index ?? -1)

    if (inside) area.add(node.index)

    return inside || node.role !== 'AXButton'
      ? node
      : { ...node, label: '', title: '', description: '' }
  })

  return area.size ? contentOf({ ...snapshot, nodes }) : undefined
}

export function sightOf(snapshot: AxSnapshot, probe?: MessageProbe): Sight {
  const typed = insideField(snapshot)
  const saveSheet = isTextEditSaveSheet(snapshot)
  const menu = new Set<number>()
  const safari = snapshot.site && snapshot.bundleId === 'com.apple.Safari'
  const { nodes: shown } = withoutBrowserChanges(snapshot)
  const nodes = shown.filter(({ role, index, parent_index }) => {
    if (
      safari &&
      ((role === 'AXMenuBar' && parent_index === null) ||
        (parent_index !== null && menu.has(parent_index)))
    ) {
      menu.add(index)

      return false
    }

    return !FIELDS.has(role) && !FOLLOWS_TYPING.test(role) && !typed(parent_index)
  })

  const { screen, places } = numberedView(snapshot)

  return {
    screen,
    places,
    named: (role) =>
      snapshot.nodes.flatMap((node) =>
        node.role === role && node.enabled !== false ? node.label || node.title || [] : [],
      ),
    window: {
      appPid: snapshot.pid,
      windowId: snapshot.window_id,
      identity: snapshot.surfaceIdentity,
      bundleId: snapshot.bundleId,
      windowTitle: snapshot.windowTitle,
      site: snapshot.site,
    },
    content: placeOf(snapshot, saveSheet),
    ...(saveSheet && { saveSheet: true }),
    draft: (action) => expectedDraft(snapshot, action),
    ...pageContent(snapshot, typed),
    // Cut short, its end was never seen: it matches no other reading.
    around: snapshot.cut === true ? snapshot.snapshot_id : contentOf({ ...snapshot, nodes }),
    ...(snapshot.cut === 'start' && { longer: true as const }),
    ...(snapshot.cut === 'start' && safari && { unnamedButtons: unnameBrowserButtons(snapshot) }),
    ...(safari && {
      tabs: contentOf({ ...snapshot, nodes: snapshot.nodes.filter(({ role }) => TAB.test(role)) }),
    }),
    tab: snapshot.tab,
    names: openNames(snapshot),
    get sentItems() {
      return messageItems(snapshot, typed, probe)
    },
    page: showsPage(snapshot),
    ...(!snapshot.cut && { pageFields: pageFields(snapshot) }),
  }
}

function pageFields({ nodes }: AxSnapshot) {
  const area = new Set<number>()

  return nodes.flatMap(({ index, role, parent_index, label, title, description }) => {
    if (role !== 'AXWebArea' && (parent_index === null || !area.has(parent_index))) return []
    area.add(index)

    return FIELDS.has(role) ? [{ role, label: title || description || label || '' }] : []
  })
}

export const windowView = (snapshot: AxSnapshot): WindowView => numberedView(snapshot).screen

/** Something is being written in a panel that opened over the window. */
function editorOpen({ nodes }: AxSnapshot) {
  const inside = new Set<number>()

  return nodes.some(({ index, role, parent_index }) => {
    if (role !== 'AXPopover' && (parent_index === null || !inside.has(parent_index))) return false
    inside.add(index)

    return FIELDS.has(role)
  })
}

function numberedView(snapshot: AxSnapshot) {
  const typed = insideField(snapshot, snapshot.windowsEditing)
  let above = ''
  const listed: AxSnapshot['nodes'][number][] = []
  const controls = snapshot.nodes.flatMap((node) => {
    const { role, label, title, description, enabled, parent_index, index } = node

    if (role === 'AXSecureTextField' || enabled === false || typed(parent_index, index)) return []
    if (snapshot.windowsEditing?.hideLabel.has(index)) return []
    // The driver gives a field with no name what was typed in it as its label.
    const text = (FIELDS.has(role) ? '' : label) || title || description || ''
    const name = redactKeepingReceipt(text, above)

    above = text

    if (!name && !FIELDS.has(role)) return []
    listed.push(node)

    return [
      {
        role,
        label: name,
        ...(node.on !== undefined && { on: node.on }),
        ...(node.text && { text: node.text }),
      },
    ]
  })
  const pageText = snapshot.pageText
    ?.slice(0, MAX_CONTROLS)
    .map((text, at, words) => redactKeepingReceipt(text, words[at - 1] ?? ''))
    .filter(Boolean)

  const { numbers, places } = numbersOf(snapshot.nodes, listed.slice(0, MAX_CONTROLS))
  const screen: WindowView = {
    app: redactAxLabel(snapshot.appName),
    title: redactAxLabel(snapshot.windowTitle),
    ...(editorOpen(snapshot) && { editorOpen: true as const }),
    controls: controls.slice(0, MAX_CONTROLS).map((control, at) => {
      const n = numbers.get(listed[at]!.index)

      return n === undefined ? control : { n, ...control }
    }),
    ...(pageText?.length && { pageText }),
    ...((snapshot.pageText?.length ?? 0) > MAX_CONTROLS && { pageTextMore: true as const }),
    more: snapshot.cut !== undefined || controls.length > MAX_CONTROLS,
    ...(snapshot.cut === true && { cut: snapshot.cut }),
  }

  return { screen, places }
}
