import { isRecord, opaque } from '../../shared/mexerica/chrome-wire-values.ts'
import { PAGE_DISCOVERY, pageRequestFrom } from '../../shared/mexerica/skyberga-chrome-wire.ts'
import { chrome } from '../chrome-api.ts'
import { pageAddress } from './page-address.ts'
import { pageFrames } from './page-frames.ts'

import type { pairChromePage } from './page-link.ts'
import type { ChromePageScope } from '../../shared/mexerica/skyberga-chrome-permission.ts'

declare const __SKYBERGA_CHROME_WRITE__: boolean

const writes = typeof __SKYBERGA_CHROME_WRITE__ !== 'undefined' && __SKYBERGA_CHROME_WRITE__

type Link = NonNullable<Awaited<ReturnType<typeof pairChromePage>>>
type Lease = NonNullable<Awaited<ReturnType<ReturnType<typeof pageAddress>>>>
type Active = {
  request: string
  scope: ChromePageScope
  lease: Lease
  verify: ReturnType<Link['verifier']>
}

export function createChromePageWorker(
  allowed: (origin: string, scope: ChromePageScope) => Promise<boolean>,
) {
  let active: Active | undefined
  const address = pageAddress()
  const loaded = new Set<string>()
  const ended = new Set<string>()

  async function send(job: Active, phase: string, marker?: string, ref?: string) {
    const { origin, tabId, documentId } = job.lease.address

    return chrome.tabs.sendMessage(
      tabId,
      { type: 'skyberga-page', request: job.request, origin, phase, marker, ref },
      {
        documentId,
      },
    )
  }

  function release() {
    const job = active

    active = undefined
    if (job) {
      ended.add(job.request)

      return send(job, 'release').then(
        (result) => isRecord(result) && result.ok === true,
        () => false,
      )
    }

    return Promise.resolve(true)
  }

  chrome.runtime.onMessage.addListener((raw, sender) => {
    const job = active

    if (
      job &&
      isRecord(raw) &&
      raw.type === 'page-stop' &&
      raw.request === job.request &&
      sender.id === chrome.runtime.id &&
      sender.frameId === 0 &&
      sender.tab?.id === job.lease.address.tabId &&
      sender.documentId === job.lease.address.documentId
    )
      void release()
  })

  async function current(job: Active, signal: AbortSignal) {
    const here = () => active === job && !signal.aborted && job.lease.current()

    return (
      here() &&
      (await allowed(job.lease.address.origin, job.scope)) &&
      here() &&
      (await job.lease.verify()) &&
      here()
    )
  }

  async function run(job: Active, raw: unknown, signal: AbortSignal) {
    const command = await job.verify(raw)

    if (!command || !isRecord(command.data) || signal.aborted || active !== job) return null
    const { phase, marker, ref } = command.data

    if (phase === 'release') {
      return { command, result: { ok: await release() } }
    }
    const writing = writes && (phase === 'target' || phase === 'click') && opaque(ref)

    if (!writing && phase !== 'mark' && phase !== 'confirm' && phase !== 'controls') return null
    if (!(await current(job, signal))) return { command, result: { ok: false } }
    const { tabId, documentId, origin } = job.lease.address

    if (phase === 'controls' || writing) {
      const frames = await chrome.webNavigation.getAllFrames({ tabId })

      if (!(await current(job, signal))) return { command, result: { ok: false } }
      if (frames && pageFrames(frames, documentId, origin).otherSite)
        return { command, result: { ok: false, otherSite: true } }
    }

    if (phase === 'mark' && !loaded.has(documentId)) {
      if (loaded.size > 64) loaded.clear()
      const placed = await chrome.scripting.executeScript({
        target: { tabId, documentIds: [documentId] },
        files: ['page-document.js'],
        world: 'ISOLATED',
      })

      if (
        placed.length !== 1 ||
        placed[0]?.documentId !== documentId ||
        !(await current(job, signal))
      )
        return { command, result: { ok: false } }
      loaded.add(documentId)
    }
    const result = await send(
      job,
      phase,
      typeof marker === 'string' ? marker : undefined,
      typeof ref === 'string' ? ref : undefined,
    )

    return { command, result: (await current(job, signal)) ? result : { ok: false } }
  }

  return {
    release,
    async take(link: Link, signal: AbortSignal) {
      const wire = await link.poll(signal)
      const request = pageRequestFrom(wire)

      if (!request || signal.aborted) return
      const job = active

      if (job?.request === request) {
        const result = await run(job, wire, signal)

        if (result) {
          await link.answer(result.command, result.result, signal)

          return
        }
      }
      const command = await link.verifier({ request, ...PAGE_DISCOVERY })(wire)

      if (
        writes &&
        command &&
        !signal.aborted &&
        isRecord(command.data) &&
        command.data.phase === 'revoke' &&
        opaque(command.data.work)
      ) {
        const work = command.data.work

        ended.add(work)
        const stopped = active?.request !== work || (await release())

        await link.answer(command, { ok: stopped }, signal)

        return
      }
      if (
        !command ||
        !isRecord(command.data) ||
        command.data.phase !== 'discover' ||
        signal.aborted
      )
        return
      const { scope } = command.data

      if ((scope !== 'all' && scope !== 'selected') || ended.has(request) || ended.size >= 1024) {
        await link.answer(command, null, signal)

        return
      }
      if (job?.request === request) {
        if (job.scope !== scope || !(await current(job, signal))) {
          void release()
          await link.answer(command, null, signal)

          return
        }
        job.verify = link.verifier({ request, ...job.lease.address })
        await link.answer(command, job.lease.address, signal)

        return
      }
      await release()
      const lease = await address()

      if (
        !lease ||
        signal.aborted ||
        !(await allowed(lease.address.origin, scope)) ||
        !(await lease.verify())
      ) {
        await link.answer(command, null, signal)

        return
      }
      active = { request, scope, lease, verify: link.verifier({ request, ...lease.address }) }
      await link.answer(command, lease.address, signal)
    },
  }
}
