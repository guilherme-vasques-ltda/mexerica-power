import { isRecord, opaque } from '../shared/mexerica/chrome-wire-values.ts'
import { matchLocale } from '../src/i18n/languages.ts'
import { BAR_LOCALES } from '../src/mexerica/skyberga/copy.bar.ts'
import { chrome } from './chrome-api.ts'
import { ControlBanner } from './control-banner.ts'
import { readPageTarget } from './mexerica/page-target.ts'

declare const __SKYBERGA_CHROME_WRITE__: boolean

const isolated = globalThis as typeof globalThis & { mexericaPageDocument?: true }
const writes = typeof __SKYBERGA_CHROME_WRITE__ !== 'undefined' && __SKYBERGA_CHROME_WRITE__

if (window === window.top && !isolated.mexericaPageDocument) {
  isolated.mexericaPageDocument = true
  const banner = new ControlBanner()
  const locale = matchLocale(navigator.language) ?? 'en'
  const local = locale === 'en' ? undefined : BAR_LOCALES[locale]
  const words = { label: `Skyberga · ${local?.Reading ?? 'Reading'}`, stop: local?.Stop ?? 'Stop' }
  let permit:
    | {
        request: string
        url: string
        confirmed: boolean
        expires: number
        page?: NonNullable<ReturnType<typeof readPageTarget>>
        chosen?: string
      }
    | undefined
  let expiry: ReturnType<typeof setTimeout> | undefined
  let stopped: string | undefined

  const clear = () => {
    clearTimeout(expiry)
    permit = undefined
    banner.release()
  }
  const stop = () => {
    if (!permit) return
    stopped = permit.request
    clear()
    if (stopped)
      void chrome.runtime.sendMessage({ type: 'page-stop', request: stopped }).catch(() => {})
  }

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') stop()
  })
  window.addEventListener('pagehide', stop)
  if (writes)
    for (const event of ['pointerdown', 'pointermove', 'keydown', 'wheel'] as const)
      window.addEventListener(
        event,
        (input) => {
          if (input.isTrusted) stop()
        },
        { capture: true, passive: true },
      )
  chrome.runtime.onMessage.addListener((raw, sender, reply) => {
    if (
      sender.id !== chrome.runtime.id ||
      sender.tab ||
      !isRecord(raw) ||
      raw.type !== 'skyberga-page' ||
      !opaque(raw.request)
    )
      return
    const { request, phase, marker, origin, ref } = raw

    if (phase === 'release' && (!permit || permit.request === request)) {
      stopped = request
      clear()

      return reply({ ok: true })
    }
    if (request === stopped || document.visibilityState !== 'visible' || origin !== location.origin)
      return reply({ ok: false })
    if (phase === 'mark' && typeof marker === 'string' && /^[\w-]{32}$/u.test(marker)) {
      clear()
      permit = { request, url: location.href, confirmed: false, expires: performance.now() + 3000 }
      expiry = setTimeout(clear, 3000)
      banner.mount(stop, words)

      return reply({ ok: banner.prove(marker) })
    }
    if (
      permit?.request !== request ||
      permit.url !== location.href ||
      permit.expires <= performance.now() ||
      !banner.visible()
    )
      return reply({ ok: false })
    if (phase === 'confirm' && typeof marker === 'string') {
      const confirmed = banner.proved(marker)

      if (!confirmed || !permit) return reply({ ok: false })
      permit.confirmed = true

      return reply({ ok: true })
    }
    if (phase === 'controls' && permit.confirmed && chrome.dom) {
      permit.confirmed = false
      const page = readPageTarget(document, (node) => banner.contains(node), chrome.dom)

      if (!page) return reply({ ok: false, protected: true })
      const codec = new TextEncoder()
      let size = 0
      const controls: { role: string; name: string; enabled: boolean; ref?: string }[] = []

      for (const { role, name, enabled, ref } of page.controls) {
        const control = { role, name, enabled, ...(writes && { ref }) }

        size += codec.encode(JSON.stringify(control)).length + 1
        if (size > 40_000) break
        controls.push(control)
      }
      const cut = page.cut || controls.length !== page.controls.length

      if (writes && !cut) permit.page = page

      return reply({ ok: true, cut, controls })
    }
    if (writes && permit.page && opaque(ref)) {
      const { page } = permit
      const one = permit
      const live = () =>
        permit === one &&
        one.expires > performance.now() &&
        one.url === location.href &&
        document.visibilityState === 'visible' &&
        banner.visible()

      if (phase === 'target') {
        void page.witness(ref).then(
          (tag) => {
            if (!tag || !live()) return reply({ ok: false })
            one.chosen = ref

            return reply({ ok: true, tag })
          },
          () => reply({ ok: false }),
        )

        return true
      }
      if (phase === 'click' && one.chosen === ref) {
        one.chosen = undefined

        return reply({ status: page.attempt(ref, { kind: 'click' }, live) })
      }
    }
    reply({ ok: false })
  })
}
