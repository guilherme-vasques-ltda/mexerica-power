// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/* eslint max-lines: ["error", 387] -- What one reading of a window tells is kept in one place. */
import { createHash } from 'node:crypto'

import { aimFor, checkoutIn, deletesIn } from './aim.ts'
import { eventIn } from './calendar-event.ts'
import { endingOfButton } from './label-ending.ts'
import { calledIn, redactedBeside, speaksOfBirth, toldApart, withBeside } from './beside.ts'
import { redactAxLabel } from './decision-client.ts'
import { redactKeepingDates } from './readable-dates.ts'
import { ordinaryOrigin } from './browser-page.ts'
import { DATES, optionTwins } from './named-alike.ts'
import { openNames } from './window-names.ts'
import { provenFieldLabels } from './windows-headings.ts'
import { asksPassword, withoutBrowserChanges } from './browser-content.ts'
import { asksCard } from './confirm-policy.ts'
import { causeIn } from './step-cause.ts'
import { showsPage } from './recipient.ts'
import { FIELDS, insideField, singleField, withoutText } from './single-field.ts'
import { pageForm } from './page-form.ts'
import { redactKeepingReceipt } from './receipt-number.ts'
import { expectedDraft, messageItems } from './step-draft.ts'
import { isTextEditSaveSheet } from './save-desktop.ts'

import type { AxSnapshot } from './ax-resolver.ts'
import type { SurfaceIdentity, WindowAddress } from './safety-gate.ts'
import type { StepCause } from './step-cause.ts'
import type { MessageProbe } from './step-draft.ts'
import type { WorkStep } from './work-step.ts'

const MAX_CONTROLS = 400
const MAX_TEXTS = 150

export type WindowView = {
  app: string
  title: string
  controls: { role: string; label: string; on?: boolean; text?: string }[]
  pageText?: string[]
  pageTextMore?: true
  /** The titles of the other windows this app has open. */
  windows?: string[]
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
  /** In Safari, the content with the browser's own buttons unnamed. */
  unnamedButtons?: string
  /** In Safari, how many buttons of its own it shows, and the content without them. */
  beside?: { buttons: number; rest: string }
  pageContent: string | null
  /** Every text of the page itself, without the menus and buttons of the browser. Never sent. */
  pageTexts?: string[]
  /** The names on the tabs of the browser, as many times as each is there. Never sent. */
  tabNames?: string[]
  scrollTo?: (step: WorkStep) => { way: 'up' | 'down'; gap: number } | undefined
  pair?: string
  /** Whether a control is an option of the page, and chosen. `tab`: it only shows something else. */
  option?: ReturnType<typeof pageForm>['option']
  /** Whether a list of the page has chosen what was taken from it. */
  took?: ReturnType<typeof pageForm>['took']
  /** The form of one field, as the page itself proves it. Never sent. */
  oneField?: ReturnType<typeof pageForm>['oneField']
  /** Every control of a role by its name, also past what `screen` holds. Never sent. */
  named?: (role: string) => string[]
  /** The name of this control itself, without what the app added to it. Null when in doubt. */
  called?: (role: string, label: string) => string | null
  /** What a press on this control does and for whom, read whole. Never sent. */
  aim?: (role: string, label: string) => ReturnType<typeof aimFor>
  /** Why this control was not found, when the window says. */
  cause?: (role: string, label: string) => StepCause | undefined
  /** The notice in front, when it speaks of deleting. Never sent. */
  deletes?: ReturnType<typeof deletesIn>
  /** Whether any of its buttons sends. */
  sends?: () => boolean
  /** The page, or a window with no page, has a password field. Nothing else is said of it. */
  secure?: boolean
  /** The page asks for a card. Never sent. */
  checkout?: ReturnType<typeof checkoutIn>
  /** It asks for a card. Null when none was seen and it was not read whole. */
  takesCard?: boolean | null
  /** What Calendar has open. In an editor, the event may not be saved. */
  event?: ReturnType<typeof eventIn>
  /** A field of the browser itself, outside the page. */
  own?: (step: WorkStep) => boolean
  /** The content that typing leaves as it is: no fields, and no buttons, which often follow them. */
  around: string
  /** The tabs of a browser: the same form may be open in another one, about someone else. */
  tabs?: string
  /** The helper's number for the tab and address in front. Compared here, never sent. */
  tab?: string
  /** Whether fields still show what was typed, read under the grant that wrote them, or this one. */
  holds?: (fields: readonly WorkStep[], generation?: number) => Promise<boolean>
  /** Who or what is open, as the window itself says. Compared here, never sent. */
  names: string[]
  sentItems: ReturnType<typeof messageItems>
  draft?: (action: WorkStep, privateMessage?: boolean) => ReturnType<typeof expectedDraft>
  /** `content` without what the field of this step holds, which the person may change. */
  besideText?: (step: WorkStep) => string | null
  /** A page of a browser is open, not a program. */
  page: boolean
}

export type StepWindow = SurfaceIdentity &
  Pick<AxSnapshot, 'bundleId' | 'site'> & {
    windowTitle?: string
  }

/** The same window, whatever its title says now. */
export const sameWindow = (a: WindowAddress, b: WindowAddress) =>
  a.appPid === b.appPid && a.windowId === b.windowId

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

/** A page that grows past its window gets a scroll bar, which says nothing when it has no text. */
function withoutScrollBars(nodes: AxSnapshot['nodes']) {
  const bars = new Set<number>()

  return nodes.filter(({ index, role, parent_index, label, title, description }) => {
    const bare = !label && !title && !description

    if (!bare || (role !== 'AXScrollBar' && !bars.has(parent_index ?? -1))) return true
    bars.add(index)

    return false
  })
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
        withoutScrollBars(nodes).map(({ role, label, title, description }) => [
          role,
          label,
          title,
          description,
        ]),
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
    toldApart(snapshot.nodes, wanted, redactedLabel, speaksOfBirth(snapshot)) ??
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
    scrollTo({ selector, step }: WorkStep) {
      if (!snapshot.site || !selector?.redactedLabel || !snapshot.frontmost) return
      if (step?.action !== 'type_text' && step?.action !== 'click') return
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
      const below = field.y + field.height - y - height

      if (field.y < y) return { way: 'up' as const, gap: y - field.y }
      if (below > 0) return { way: 'down' as const, gap: below }
    },
    pageContent: nodes.some(({ role }) => FIELDS.has(role))
      ? contentOf({ ...snapshot, nodes })
      : null,
    pair: snapshot.site ? singleField(nodes, snapshot.windowTitle) : undefined,
    ...pageForm(snapshot, area, called),
  }
}

/**
 * A page still loading renames a button of Safari. Those outside the page stay, without names.
 * `beside`: how many they are, and all the rest.
 */
function unnameBrowserButtons(snapshot: AxSnapshot) {
  const area = new Set<number>()
  const own = new Set<number>()
  const nodes = snapshot.nodes.map((node) => {
    const inside = node.role === 'AXWebArea' || area.has(node.parent_index ?? -1)

    if (inside) area.add(node.index)

    if (inside || node.role !== 'AXButton') return node
    own.add(node.index)

    return { ...node, label: '', title: '', description: '' }
  })

  if (!area.size) return {}
  const rest = nodes.filter(({ index }) => !own.has(index))

  return {
    unnamedButtons: contentOf({ ...snapshot, nodes }),
    beside: { buttons: own.size, rest: contentOf({ ...snapshot, nodes: rest }) },
  }
}

export function sightOf(snapshot: AxSnapshot, probe?: MessageProbe): Sight {
  const typed = insideField(snapshot)
  const saveSheet = isTextEditSaveSheet(snapshot)
  const menu = new Set<number>()
  const safari = snapshot.site && snapshot.bundleId === 'com.apple.Safari'
  const nodes = withoutBrowserChanges(snapshot).nodes.filter(({ role, index, parent_index }) => {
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

  return {
    screen: windowView(snapshot),
    secure: asksPassword(snapshot),
    checkout: showsPage(snapshot) ? checkoutIn(snapshot) : null,
    takesCard: asksCard(snapshot.nodes) || (snapshot.cut ? null : false),
    event: eventIn(snapshot),
    named: (role) =>
      snapshot.nodes.flatMap((node) =>
        node.role === role && node.enabled !== false ? node.label || node.title || [] : [],
      ),
    called: (role, label) => calledIn(snapshot, role, label),
    aim: (role, label) => aimFor(snapshot, role, label),
    cause: (role, label) => causeIn(snapshot, role, label),
    deletes: deletesIn(snapshot),
    // Cut, the button may be in the part that was not read.
    sends: () =>
      !!snapshot.cut ||
      snapshot.nodes.some(
        (node) => node.enabled !== false && endingOfButton(node)?.ends === 'send',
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
    besideText: (step) => {
      const beside = withoutText(snapshot, step)

      return beside && placeOf(beside)
    },
    ...(saveSheet && { saveSheet: true }),
    draft: (action, privateMessage) => expectedDraft(snapshot, action, privateMessage),
    ...pageContent(snapshot, typed),
    // Cut short, its end was never seen: it matches no other reading.
    around: snapshot.cut === true ? snapshot.snapshot_id : contentOf({ ...snapshot, nodes }),
    ...(snapshot.cut === 'start' && { longer: true as const }),
    ...(safari && unnameBrowserButtons(snapshot)),
    ...(safari && {
      tabs: contentOf({ ...snapshot, nodes: snapshot.nodes.filter(({ role }) => TAB.test(role)) }),
    }),
    tab: snapshot.tab,
    names: openNames(snapshot),
    get sentItems() {
      return messageItems(snapshot, typed, probe)
    },
    page: showsPage(snapshot),
  }
}

export function windowView(snapshot: AxSnapshot): WindowView {
  const typed = insideField(snapshot, snapshot.windowsEditing)
  const captions = provenFieldLabels(snapshot)
  let above = ''
  const birth = speaksOfBirth(snapshot)
  const twins = optionTwins(snapshot.nodes)
  const controls = snapshot.nodes.flatMap((node) => {
    const { role, label, title, description, enabled, parent_index, index } = node

    if (role === 'AXSecureTextField' || enabled === false || typed(parent_index, index)) return []
    if (twins.has(index)) return []
    if (snapshot.windowsEditing?.hideLabel.has(index)) return []
    const fixedLabel = FIELDS.has(role)
      ? (snapshot.windowsEditing?.fileNames.get(index) ?? captions.get(index))
      : label
    const text = fixedLabel || title || description || ''
    const own = redactKeepingReceipt(text, above, birth)
    const name = own && withBeside(own, redactedBeside(snapshot.nodes, node, birth))

    above = text

    return name || FIELDS.has(role) || DATES.has(role)
      ? [
          {
            role,
            label: name,
            ...(node.on !== undefined && { on: node.on }),
            ...(node.text && { text: node.text }),
          },
        ]
      : []
  })
  const pageText = snapshot.pageText
    ?.slice(0, MAX_TEXTS)
    .map((text, at, words) => redactKeepingReceipt(text, words[at - 1] ?? '', birth))
    .filter(Boolean)

  return {
    app: redactAxLabel(snapshot.appName),
    title: redactKeepingDates(snapshot.windowTitle, '', birth),
    controls: controls.slice(0, MAX_CONTROLS),
    ...(pageText?.length && { pageText }),
    ...((snapshot.pageText?.length ?? 0) > MAX_TEXTS && { pageTextMore: true as const }),
    more: snapshot.cut !== undefined || controls.length > MAX_CONTROLS,
    ...(snapshot.cut === true && { cut: snapshot.cut }),
  }
}
