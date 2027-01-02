// Short words for what Skyberga is about to do and to what, built only from the redacted
// fields of a snapshot.
import { sky } from './copy.ts'

import type { Action, PointPin } from '../../../../../packages/skyberga/src/v1.3.ts'
import type { SkyKey, SkyLanguage, SkyVars } from './copy.ts'

export type Say = (key: SkyKey, vars?: SkyVars) => string

export const sayIn =
  (language?: SkyLanguage): Say =>
  (key, vars) =>
    sky(key, vars, language)

const PHRASES: Record<Action, SkyKey> = {
  show: 'show the target',
  click: 'click “{target}”',
  type_text: 'type in “{target}”',
  scroll: 'scroll “{target}”',
  get_browser_state: 'read the page',
  browser_click: 'click “{target}” on the page',
  browser_type: 'type in “{target}” on the page',
  browser_navigate: 'open an address',
}

const VERBS: Record<Action, SkyKey> = {
  show: 'Show the target',
  click: 'Click',
  type_text: 'Type',
  scroll: 'Scroll',
  get_browser_state: 'Read the page',
  browser_click: 'Click on the page',
  browser_type: 'Type on the page',
  browser_navigate: 'Open an address',
}

const ROLES: Record<string, SkyKey> = {
  AXButton: 'Button',
  AXTextField: 'Text field',
  AXTextArea: 'Text field',
  AXSearchField: 'Text field',
  AXLink: 'Link',
  AXCheckBox: 'Checkbox',
  AXMenuItem: 'Menu item',
}

/** The action in the middle of a sentence: `click “Send”`. */
export function actionPhrase(action: Action, target: string, say: Say = sky): string {
  return say(PHRASES[action], { target })
}

/** The action as a label of its own: `Click`. */
export function actionVerb(action: Action, say: Say = sky): string {
  return say(VERBS[action])
}

/** A plain name for an accessibility role; roles with no name here read as `Element`. */
export function roleLabel(role: string, say: Say = sky): string {
  return say(ROLES[role] ?? 'Element')
}

/** Shortens a long title from the middle, so both its start and its end stay readable. */
export function middleTruncate(text: string, max = 48): string {
  if (text.length <= max) return text
  const keep = max - 1
  const head = Math.ceil(keep / 2)

  return `${text.slice(0, head).trimEnd()}…${text.slice(text.length - (keep - head)).trimStart()}`
}

/** What a pin points at, in the person's words: the element, or an area they drew. */
export function pinLabel(pin: PointPin, say: Say = sky): string {
  return pin.kind === 'region' || !pin.elementLabel.trim() ? say('Selected area') : pin.elementLabel
}
