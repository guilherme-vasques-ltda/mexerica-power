import { isRecord } from '../src/mexerica/chrome-agent/arguments.ts'
import { DISCONNECT_MS } from '../src/mexerica/chrome-agent/contract.ts'

import { chrome } from './chrome-api.ts'
import { clickElement, pressKey, readDocument, typeInto } from './content-dom.ts'
import { ControlBanner } from './control-banner.ts'

import type { ChromeCommand, ChromeReply } from '../src/mexerica/chrome-agent/contract.ts'

type Context = {
  tab: string
  document: string
  frame: string
  revision: number
  leaseId: string
  url: string
}
export type DocumentMessage =
  | { type: 'control'; target: Context; banner: boolean }
  | { type: 'release' }
  | { type: 'document'; target: Context; command: ChromeCommand }

function install(): void {
  const banner = new ControlBanner()
  const refs = new Map<string, Element>()
  let context: Context | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  let blockedLease: string | undefined
  const release = () => {
    clearTimeout(timer)
    refs.clear()
    banner.release()
    context = undefined
  }
  const stop = () => {
    if (!context) return
    blockedLease = context.leaseId
    release()
    void chrome.runtime
      .sendMessage({ type: 'document-stop', leaseId: blockedLease })
      .catch(() => {})
  }
  const documentCall = (message: Extract<DocumentMessage, { type: 'document' }>): ChromeReply => {
    const { target, command } = message

    if (
      !context ||
      context.document !== target.document ||
      context.revision !== target.revision ||
      context.leaseId !== command.leaseId ||
      command.deadline <= Date.now() ||
      target.url !== location.href ||
      (window === window.top && !banner.visible())
    )
      return { ok: false, code: 'DOCUMENT_UNAVAILABLE' }

    return runDocument(command, target, refs, banner)
  }

  chrome.runtime.onMessage.addListener((raw, sender, respond) => {
    if (sender.id !== chrome.runtime.id || sender.tab || !isRecord(raw)) return
    const message = raw as DocumentMessage

    if (message.type === 'release') {
      release()
      respond({ ok: true })
    } else if (message.type === 'control') {
      const target = message.target

      if (
        blockedLease === target.leaseId ||
        target.url !== location.href ||
        message.banner !== (window === window.top)
      )
        return respond({ ok: false })
      if (context?.revision !== target.revision || context.document !== target.document)
        refs.clear()
      if (context && message.banner && !banner.visible()) {
        stop()

        return respond({ ok: false })
      }
      context = target
      if (message.banner) banner.mount(stop)
      clearTimeout(timer)
      timer = setTimeout(release, DISCONNECT_MS)
      respond({ ok: true })
    } else if (message.type === 'document') {
      respond(documentCall(message))
    }
  })
}

function runDocument(
  command: ChromeCommand,
  target: Context,
  refs: Map<string, Element>,
  banner: ControlBanner,
): ChromeReply {
  if (command.tool === 'chrome_read') {
    const entries = readDocument(refs, command.arguments.limit ?? 60, (element) =>
      banner.contains(element),
    )

    return {
      ok: true,
      data: entries.map((entry) => ({
        ...entry,
        ref: entry.ref
          ? {
              tab: target.tab,
              frame: target.frame,
              document: target.document,
              revision: target.revision,
              ref: entry.ref,
            }
          : undefined,
      })),
    }
  }
  if (command.tool === 'chrome_scroll') {
    window.scrollBy({ top: command.arguments.deltaY, behavior: 'instant' })

    return { ok: true }
  }
  if (
    command.tool !== 'chrome_click' &&
    command.tool !== 'chrome_type' &&
    command.tool !== 'chrome_press_key'
  )
    return { ok: false, code: 'ACCESS_DENIED' }
  const ref = command.arguments.element
  const element = refs.get(ref.ref)

  if (
    !element?.isConnected ||
    ref.tab !== target.tab ||
    ref.frame !== target.frame ||
    ref.document !== target.document ||
    ref.revision !== target.revision
  )
    return { ok: false, code: 'STALE_ELEMENT' }
  if (command.tool === 'chrome_click') return clickElement(element)
  if (command.tool === 'chrome_type') return typeInto(element, command.arguments)

  return pressKey(element, command.arguments)
}

const state = globalThis as typeof globalThis & { mexericaContentInstalled?: boolean }

if (!state.mexericaContentInstalled) {
  state.mexericaContentInstalled = true
  install()
}
