// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { getDomain } from 'tldts'

import { LocalBrowserStream } from '../local-runtime/browser-stream.ts'
import { createCliBrowser } from '../local-runtime/cli-browser.ts'
import { within } from '../local-runtime/cli-chromium.ts'
import { failed } from '../local-runtime/cua-host.ts'

import { browserEgress, publicBrowserAddress } from './managed-browser-egress.ts'
import { probeManagedBrowser, startManagedChromium } from './managed-browser-probe.ts'

import type { BrowserCall } from '../local-runtime/browser-stream.ts'
import type { CuaToolResult } from '../local-runtime/cua-host.ts'

export type ManagedBrowserStatus = 'available' | 'missing' | 'unsafe' | 'disabled'

const lifetime = 5 * 60_000
const idle = 45_000
const limit = 2
const instructions =
  'This page needs personal input or a human check. Stop and ask the person to continue on their own computer.'
const blocked = 'The managed browser can open public web pages only.'
const failedNavigation = 'The managed browser could not open the page.'
const allowed = new Set(['tabs', 'open', 'navigate', 'look', 'close'])
const sensitive =
  /(?:^|[/._-])(?:log[-_]?in|sign[-_]?in|oauth|saml|captcha|challenge|checkout|password)(?:$|[/._-])/i
const visiblePage = `({
  url: location.href,
  blocked: /captcha|verify (?:you are|you're) (?:a )?human|access denied/i.test(document.title + ' ' + (document.body?.innerText ?? '').slice(0, 500)) ||
    !!document.querySelector('input[type=password], input[autocomplete=one-time-code], input[autocomplete^=cc-], iframe[src*=captcha]'),
  text: (document.body?.innerText ?? '').slice(0, 2200)
})`

const text = (value: unknown): CuaToolResult => ({
  content: [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value) }],
})

function payload<T>(value: CuaToolResult): T {
  const part = value.content[0]

  if (
    value.isError ||
    !part ||
    typeof part !== 'object' ||
    !('text' in part) ||
    typeof part.text !== 'string'
  )
    throw new Error(failedNavigation)

  return JSON.parse(part.text) as T
}

async function publicPage(value: string) {
  const url = new URL(value)

  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.port)
    throw new Error(blocked)
  if (sensitive.test(decodeURIComponent(url.pathname))) throw new Error(instructions)
  await publicBrowserAddress(url.hostname)

  return url
}

const scope = /^[a-z0-9._:-]{1,160}$/i

type Call = BrowserCall & { owner?: string }
type Tab = { tab: number; url: string }
type Page = { blocked: boolean; url: string; text: string }

export function managedBrowser(
  executable: string | undefined,
  setting: string | undefined,
  report: () => void,
) {
  const enabled = setting === 'on'
  let status: ManagedBrowserStatus = !enabled ? 'disabled' : executable ? 'unsafe' : 'missing'
  let epoch = 0
  const ended = new Map<string, number>()
  const turns = new Map<string, { stop: () => void; run: (call: Call) => Promise<CuaToolResult> }>()
  let proxy: Awaited<ReturnType<typeof browserEgress>> | undefined

  async function start() {
    if (!enabled || !executable || process.getuid?.() === 0 || process.platform !== 'linux') return
    const at = epoch
    const localProxy = await browserEgress()

    if (
      epoch !== at ||
      !(await probeManagedBrowser(executable, localProxy.flags)) ||
      epoch !== at
    ) {
      localProxy.close()

      return
    }
    proxy = localProxy
    status = 'available'
    report()
  }

  const make = (key: string, flags: string[], binary: string) => {
    const browser = startManagedChromium(binary, flags)
    const operate = createCliBrowser(() => browser, '', null, true)
    const started = Date.now()
    let timer: ReturnType<typeof setTimeout>
    let stopped = false
    let busy = false

    const stop = () => {
      if (stopped) return
      clearTimeout(timer)
      stopped = true
      turns.delete(key)
      browser.stop?.()
    }

    void browser.exited.then(stop)

    async function run(call: Call) {
      if (stopped || busy) return failed('The managed browser is busy or has closed.')
      if (!allowed.has(call.action)) return failed(instructions)
      const tab = call.tab

      busy = true
      try {
        if (call.action === 'open' || call.action === 'navigate') {
          await publicPage(call.url ?? '')
          const page = payload<Tab>(await operate(call))

          try {
            await publicPage(page.url)
            const view = payload<Page>(
              await operate({ ...call, action: 'eval', tab: page.tab, script: visiblePage }),
            )

            if (view.blocked) throw new Error(instructions)
            const observed = await publicPage(view.url)

            return text({ tab: page.tab, domain: getDomain(observed.hostname) })
          } catch (error) {
            await operate({ ...call, action: 'close', tab: page.tab })

            throw error
          }
        }
        if (call.action === 'tabs') {
          const tabs = payload<Tab[]>(await operate(call))

          return text(tabs.map((page) => ({ tab: page.tab })))
        }
        if (tab === undefined || !Number.isSafeInteger(tab) || tab < 1)
          return failed('Use a tab opened in this turn.')
        if (call.action === 'close') return await operate(call)
        const page = payload<Tab[]>(await operate({ ...call, action: 'tabs' })).find(
          (t) => t.tab === tab,
        )

        if (!page) return failed('Use a tab opened in this turn.')
        await publicPage(page.url)
        const view = payload<Page>(await operate({ ...call, action: 'eval', script: visiblePage }))

        if (view.blocked) {
          await operate({ ...call, action: 'close' })

          return failed(instructions)
        }

        const observed = await publicPage(view.url)

        return text({
          tab,
          domain: getDomain(observed.hostname),
          text: view.text.replace(/https?:\/\/[^\s]+/gi, '[link]'),
        })
      } catch (error) {
        if (error instanceof Error && [instructions, blocked].includes(error.message))
          return failed(error.message)

        return failed(failedNavigation)
      } finally {
        busy = false
        clearTimeout(timer)
        if (!stopped)
          timer = setTimeout(stop, Math.max(0, Math.min(idle, lifetime - (Date.now() - started))))
      }
    }

    return { run, stop }
  }

  async function run(call: Call) {
    const { owner, team, session, turn } = call

    if (![owner, team, session, turn].every((part) => typeof part === 'string' && scope.test(part)))
      return failed('The conversation does not have a browser turn.')
    if (status !== 'available' || !proxy || !executable)
      return failed('The managed browser is unavailable.')
    const key = JSON.stringify([owner, team, session, turn])
    let active = turns.get(key)

    if (call.action === 'end_turn') {
      active?.stop()
      ended.set(key, Date.now())
      for (const [closed, at] of ended) {
        if (ended.size > 256 || Date.now() - at > lifetime) ended.delete(closed)
      }

      return text('Closed browser for this turn.')
    }
    if (!allowed.has(call.action)) return failed(instructions)
    if (ended.has(key)) return failed('The browser turn has ended.')

    if (!active) {
      if (call.action === 'tabs') return text([])
      if (call.action !== 'open') return failed('Open a tab in this turn first.')
      if (turns.size >= limit) return failed('This managed computer is at its browser limit.')
      active = make(key, proxy.flags, executable)
      turns.set(key, active)
    }

    const abort = active.stop

    call.signal?.addEventListener('abort', abort, { once: true })
    try {
      return await within(active.run(call), 25_000)
    } catch {
      abort()

      return failed(failedNavigation)
    } finally {
      call.signal?.removeEventListener('abort', abort)
    }
  }

  return {
    start,
    status: () => status,
    clearTurns: () => {
      for (const turn of turns.values()) turn.stop()
    },
    stop: () => {
      epoch++
      for (const turn of turns.values()) turn.stop()
      proxy?.close()
      proxy = undefined
      if (status === 'available') status = 'unsafe'
    },
    connect: () => new LocalBrowserStream(run),
  }
}
