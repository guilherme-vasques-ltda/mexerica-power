// What Skyberga does on the page of its isolated browser, one DevTools command at a time: the
// driver only binds the tab, so the control is found, judged and acted on from here. What the
// browser itself says about a control (role, name, type) decides; the page's scripts never do.
import type { ActionIntent } from '../../../../../../packages/skyberga/src/v1.3.ts'
import { controlIdentityOf } from './control-identity.ts'
import type { ControlIdentity } from './control-identity.ts'

type Row = Record<string, unknown>
/** Null when the driver refused, failed or was not allowed to send it. */
export type CdpCall = (method: string, params: Row, allowed: () => boolean) => Promise<Row | null>
/** `after` holds while the page is still the approved one, whatever the age of the last look. */
type Gates = { read: () => boolean; write: () => boolean; after: () => boolean }
type PageIntent = Extract<ActionIntent, { browser: object }>

const record = (v: unknown): v is Row => typeof v === 'object' && v !== null && !Array.isArray(v)
const resultOf = (reply: Row | null) =>
  reply?.status === 'ok' && record(reply.result) ? reply.result : null
const valueOf = (reply: Row | null) => {
  const result = resultOf(reply)?.result

  return record(result) ? result.value : undefined
}

const roles: Record<string, string> = {
  AXButton: 'button',
  AXLink: 'link',
  AXCheckBox: 'checkbox',
  AXTextField: 'textbox',
  AXTextArea: 'textbox',
}
const TEXT_TYPES = new Set(['', 'text', 'search', 'tel', 'url', 'email', 'number'])

async function pageUrl(cdp: CdpCall, allowed: () => boolean): Promise<string | null> {
  const tree = resultOf(await cdp('Page.getFrameTree', {}, allowed))?.frameTree
  const frame = record(tree) ? tree.frame : undefined

  return record(frame) && typeof frame.url === 'string'
    ? frame.url + (typeof frame.urlFragment === 'string' ? frame.urlFragment : '')
    : null
}

export const isBoundPage = async (cdp: CdpCall, url: string, allowed: () => boolean) =>
  (await pageUrl(cdp, allowed)) === url

/** The one control of the main page with this exact role and name, or null. */
async function findControl(
  cdp: CdpCall,
  intent: PageIntent,
  control: ControlIdentity | undefined,
  allowed: () => boolean,
): Promise<number | null> {
  const role = roles[intent.target.semantic.role]
  const wanted = control?.label ?? control?.title

  if (!role || !wanted) return null
  const nodes = resultOf(await cdp('Accessibility.getFullAXTree', {}, allowed))?.nodes

  if (!Array.isArray(nodes)) return null
  const matches = nodes.filter((node: unknown): node is Row => {
    if (!record(node) || node.ignored === true || !record(node.role) || !record(node.name))
      return false
    const name = node.name.value

    return (
      (node.role.value === role || (role === 'textbox' && node.role.value === 'searchbox')) &&
      typeof name === 'string' &&
      controlIdentityOf({ label: name }).label === wanted
    )
  })
  const id = matches[0]?.backendDOMNodeId

  return matches.length === 1 && typeof id === 'number' ? id : null
}

/** What the browser says the element is. Passwords are the person's, whatever the page calls them. */
async function takesAction(
  cdp: CdpCall,
  backendNodeId: number,
  typing: boolean,
  allowed: () => boolean,
): Promise<boolean> {
  const node = resultOf(await cdp('DOM.describeNode', { backendNodeId }, allowed))?.node

  if (!record(node) || typeof node.nodeName !== 'string' || !Array.isArray(node.attributes))
    return false
  const flat = node.attributes as unknown[]
  const attribute = (name: string) => {
    const at = flat.findIndex((value, index) => index % 2 === 0 && value === name)

    return at < 0 ? undefined : String(flat[at + 1])
  }
  const tag = node.nodeName.toUpperCase()
  const type = (attribute('type') ?? '').toLowerCase()

  if (attribute('disabled') !== undefined || (tag === 'INPUT' && type === 'password')) return false
  if (/password|one-time-code|^cc-| cc-/.test(attribute('autocomplete') ?? '')) return false
  if (!typing) return true

  return tag === 'INPUT'
    ? TEXT_TYPES.has(type)
    : tag === 'TEXTAREA' || attribute('contenteditable') !== undefined
}

/** Runs in the page, on the control. True when it is what a person could reach right now. */
const REACHABLE = `(el, url) => {
  const doc = el.ownerDocument
  const box = el.getBoundingClientRect()
  const x = box.left + box.width / 2, y = box.top + box.height / 2
  const view = doc.defaultView
  return el.isConnected && view === window && view.top === view &&
    doc.location.href === url && !el.matches(':disabled, [aria-disabled="true"]') &&
    el.type !== 'password' && box.width > 0 && box.height > 0 &&
    x >= 0 && y >= 0 && x <= view.innerWidth && y <= view.innerHeight
}`

/**
 * A whole press on the control: many pages open rows and menus on the press, not on the click.
 * It answers whether something changed by it: the page, while its own handlers ran, or the control
 * itself a moment later. A change that comes later than that is never claimed.
 */
const CLICK = `async function (url) {
  if (!(${REACHABLE})(this, url)) return { status: 'refused' }
  const doc = this.ownerDocument, view = doc.defaultView
  const state = () => JSON.stringify([
    ...['aria-pressed', 'aria-selected', 'aria-checked', 'aria-expanded', 'aria-current',
      'aria-disabled'].map(name => this.getAttribute(name)),
    this.checked, this.disabled, this.value, this.isConnected, this.innerText?.slice(0, 512),
    doc.location.href,
  ])
  const box = this.getBoundingClientRect()
  const at = {
    bubbles: true, cancelable: true, composed: true, view, button: 0, detail: 1,
    clientX: box.left + box.width / 2, clientY: box.top + box.height / 2,
  }
  const pointer = { ...at, pointerId: 1, pointerType: 'mouse', isPrimary: true }
  const before = state()
  const seen = []
  const watch = new view.MutationObserver(list => { seen.push(...list) })
  watch.observe(this.getRootNode(), {
    subtree: true, childList: true, attributes: true, characterData: true,
  })
  if (this.dispatchEvent(new view.PointerEvent('pointerdown', { ...pointer, buttons: 1 })) &&
    this.dispatchEvent(new view.MouseEvent('mousedown', { ...at, buttons: 1 })))
    this.focus({ preventScroll: true })
  this.dispatchEvent(new view.PointerEvent('pointerup', { ...pointer, buttons: 0 }))
  this.dispatchEvent(new view.MouseEvent('mouseup', { ...at, buttons: 0 }))
  this.click()
  for (let turn = 0; turn < 64; turn++) await null
  seen.push(...watch.takeRecords())
  watch.disconnect()
  let changed = seen.some(({ target }) => target.isConnected && !this.contains(target))
  for (let wait = 0; !changed && wait < 16; wait++) {
    changed = state() !== before
    if (!changed) await new Promise(resolve => view.setTimeout(resolve, 25))
  }
  return { status: 'ok', changed }
}`

const CONTENT = `(el => el.matches('input, textarea') ? el.value : el.innerText)`
/** Whether the focused control can take this text, and whether it already shows it. */
const READY = `function (url, text) {
  if (!(${REACHABLE})(this, url) || this.readOnly) return { status: 'refused' }
  if (this.getRootNode().activeElement !== this) return { status: 'refused' }
  return {
    status: 'ok',
    line: this.matches('input'),
    already: ${CONTENT}(this).includes(text.replace(/\\n$/, '')),
  }
}`
const SHOWS = `function (text) {
  const plain = value => value.replace(/\\s+/g, ' ')
  return plain(${CONTENT}(this)).includes(plain(text))
}`
const ENTER = { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 }

/**
 * Does the approved action once and says what is known of its effect. Nothing is retried: a
 * command that may have arrived and has no answer leaves the effect unconfirmed.
 */
export async function actOnPage(
  cdp: CdpCall,
  intent: PageIntent,
  control: ControlIdentity | undefined,
  { read, write, after }: Gates,
): Promise<Row | null> {
  const { url } = intent.browser

  if (intent.action === 'browser_navigate') {
    const sent = resultOf(await cdp('Page.navigate', { url: intent.args.url }, write))

    return sent && { status: 'ok', url: await pageUrl(cdp, after) }
  }
  if (intent.action === 'get_browser_state')
    return (await isBoundPage(cdp, url, write)) ? { status: 'ok' } : null
  if (!(await isBoundPage(cdp, url, read))) return null
  const typing = intent.action === 'browser_type'
  const backendNodeId = await findControl(cdp, intent, control, read)

  if (backendNodeId === null || !(await takesAction(cdp, backendNodeId, typing, read))) return null
  const object = resultOf(await cdp('DOM.resolveNode', { backendNodeId }, read))?.object
  const objectId = record(object) ? object.objectId : undefined

  if (typeof objectId !== 'string') return null
  const inPage = (functionDeclaration: string, args: string[], allowed: () => boolean) =>
    cdp(
      'Runtime.callFunctionOn',
      {
        objectId,
        functionDeclaration,
        arguments: args.map((value) => ({ value })),
        awaitPromise: true,
        returnByValue: true,
      },
      allowed,
    )
  const effect = (confirmed: boolean) => ({
    status: 'ok',
    effect: confirmed ? 'confirmed' : 'unconfirmed',
  })

  if (intent.action === 'browser_click') {
    const reply = await inPage(CLICK, [url], write)

    // The click opened another page, which took the answer with it.
    if (reply?.interrupted_by_navigation === true) return effect(false)
    const clicked = valueOf(reply)

    return record(clicked) && clicked.status === 'ok' ? effect(clicked.changed === true) : null
  }
  const { text } = intent.args

  if (!resultOf(await cdp('DOM.focus', { backendNodeId }, write))) return null
  const ready = valueOf(await inPage(READY, [url, text], read))

  if (!record(ready) || ready.status !== 'ok') return null
  // A line break at the end of a one-line field is how a person sends it.
  const submits = ready.line === true && text.endsWith('\n')
  const typed = submits ? text.slice(0, -1) : text

  if (typed && !resultOf(await cdp('Input.insertText', { text: typed }, write))) return null
  if (submits) {
    await cdp('Input.dispatchKeyEvent', { type: 'keyDown', ...ENTER, text: '\r' }, write)
    await cdp('Input.dispatchKeyEvent', { type: 'keyUp', ...ENTER }, after)

    return effect(false)
  }

  // Text that was there before proves nothing about what was just typed.
  return effect(ready.already !== true && valueOf(await inPage(SHOWS, [typed], after)) === true)
}
