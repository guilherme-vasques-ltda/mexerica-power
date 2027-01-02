// The browser globals the page itself uses. web/ is checked with the Node library rather than the
// DOM one, because the main-process modules it runs keep their own Node typings.

type WebEvent = {
  readonly key?: string
  readonly newValue?: string | null
  readonly target: unknown
}

type WebListener = (event: WebEvent) => void
type WebMaybeListener = WebListener | (() => void)

declare class Element {
  readonly tagName: string
  readonly dataset: Record<string, string>
  closest(selector: string): Element | null
  addEventListener(type: string, listener: WebMaybeListener): void
}

declare class HTMLButtonElement extends Element {
  type: string
  className: string
  textContent: string | null
  append(node: Element): void
}

declare class HTMLAnchorElement extends Element {
  href: string
  download: string
  click(): void
}

type WebDocument = {
  title: string
  readonly hidden: boolean
  readonly body: Element & { append(node: Element): void }
  readonly documentElement: { lang: string; dir: string }
  hasFocus(): boolean
  createElement(tag: 'a'): HTMLAnchorElement
  createElement(tag: 'button'): HTMLButtonElement
  createElement(tag: string): Element
  addEventListener(type: string, listener: WebMaybeListener): void
}

type WebLocation = {
  readonly href: string
  readonly origin: string
  readonly pathname: string
  readonly search: string
  readonly hash: string
  reload(): void
  assign(url: string): void
}

type WebWindow = {
  open(url: string, target?: string, features?: string): unknown
  readonly location: WebLocation
  addEventListener(type: string, listener: WebMaybeListener): void
}

// eslint-disable-next-line @typescript-eslint/consistent-type-definitions -- merges with the DOM's Navigator
interface Navigator {
  readonly onLine: boolean
}

declare const __WEB_CHANNELS_MORE_URL__: string
declare const window: WebWindow
declare const document: WebDocument
declare const location: WebLocation
declare const history: { replaceState(state: unknown, title: string, url: string): void }
declare function dispatchEvent(event: Event): boolean

type RequestInfo = string | URL | Request
