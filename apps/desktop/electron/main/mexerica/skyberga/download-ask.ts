// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Safari asks the person whether a site may download files. Skyberga asks the same on the bar, and
// only a yes to it presses the button, once, in that very dialog. The helper knows the dialog by the
// words of Safari itself; what it does not know for sure is `other`, and is the person's to answer.
import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { isDeepStrictEqual } from 'node:util'
import { isBarDestination, isShownMessage } from '../../../../../../packages/skyberga/src/bar.ts'

import type { SkybergaGrant } from '../../../../../../packages/skyberga/src/v1.3.ts'
import type { SkybergaHold } from './hold.ts'
import type { WorkReport } from './step-left.ts'
import type { Sight } from './window-view.ts'
import type { WorkStep } from './work-step.ts'

type Pressed = 'pressed' | 'changed' | 'unconfirmed'
export type DownloadAsk =
  | { other: true }
  | {
      site: string
      /** The name of the button, and the question, as Safari shows them. */
      allow: string
      text: string
      press: () => Promise<Pressed>
      close: () => void
    }
/** `allowed`: whether the button was seen to work. Null when it was pressed and nothing was seen. */
export type DownloadAnswer = { site: string; allowed: boolean | null }
type Line = { other?: unknown; site?: unknown; allow?: unknown; text?: unknown; result?: unknown }

/** Safari asks a moment after the click, which by then may look done. */
export const ASKS_MS = 2000
const LOOK_MS = 3000
const PRESS_MS = 8000

/** Null when Safari is not in front or asks nothing. */
export const downloadAsk = (executor: string) => async (): Promise<DownloadAsk | null> => {
  if (process.platform !== 'darwin') return null
  const child = spawn(executor, ['--download-ask'], { stdio: ['pipe', 'pipe', 'ignore'] })
  const close = () => {
    child.kill()
  }
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]()

  child.on('error', () => {})
  child.stdin.on('error', () => {})
  async function read(ms: number): Promise<Line | null> {
    const timer = setTimeout(close, ms)

    try {
      const { value, done } = await lines.next()

      return done ? null : (JSON.parse(value) as Line)
    } catch {
      return null
    } finally {
      clearTimeout(timer)
    }
  }

  const said = await read(LOOK_MS)

  if (typeof said?.site !== 'string' || typeof said.allow !== 'string') {
    close()

    return said?.other === true ? { other: true } : null
  }

  // Safari sets the name of the site apart with marks that the bar takes for hidden ones.
  const text =
    typeof said.text === 'string' && said.text.replace(/[\u200e\u200f\u2066-\u2069]/gu, '')

  // What the bar cannot show whole is not asked there.
  if (!isShownMessage(text) || !text.includes(said.site) || !isBarDestination(said.allow)) {
    close()

    return { other: true }
  }

  return {
    site: said.site,
    allow: said.allow,
    text,
    close,
    async press() {
      child.stdin.write('yes\n')
      const result = (await read(PRESS_MS))?.result

      close()

      return result === 'pressed' || result === 'changed' ? result : 'unconfirmed'
    },
  }
}

/** A press in a page of Safari that left the page as it was: a question may be on its way. */
export function mayDownload(
  {
    steps,
    report,
    before,
  }: {
    steps: readonly WorkStep[]
    report: Pick<WorkReport, 'steps'>
    before?: Pick<Sight, 'pageTexts'>
  },
  seen: Sight,
) {
  const last = steps[report.steps.length - 1]

  return (
    /^(?:done|unconfirmed)$/u.test(report.steps.at(-1)?.status ?? '') &&
    last?.step?.action === 'click' &&
    /^AX(?:Link|Button)$/u.test(last.selector?.role ?? '') &&
    seen.page &&
    seen.window.bundleId === 'com.apple.Safari' &&
    (!before?.pageTexts || isDeepStrictEqual(before.pageTexts, seen.pageTexts))
  )
}

/**
 * Asks it on the bar. A no holds for that site until the next request, and a yes for this once. In a
 * place that is protected nothing is read, asked or pressed: `may` is looked at before each of them.
 */
export function createDownloadQuestion(
  read: (() => Promise<DownloadAsk | null>) | undefined,
  hold: Pick<SkybergaHold, 'wait'>,
  may: (grant: SkybergaGrant, site?: string) => boolean,
) {
  let turn = ''
  const refused = new Set<string>()

  return async (grant: SkybergaGrant, turnId: string, signal: AbortSignal) => {
    const ask = grant.mode === 'act' && may(grant) ? await read?.() : null

    if (!ask) return null
    if ('other' in ask) return { asksPerson: true as const }
    const { site, allow, text, press, close } = ask

    try {
      if (!may(grant, site)) return null
      if (turn !== turnId) refused.clear()
      turn = turnId
      if (signal.aborted || refused.has(site)) return { download: { site, allowed: false } }
      const question = { kind: 'approve', what: 'other', to: allow, message: text } as const
      const held = await hold.wait(grant, question, signal)

      if (held === 'cancelled') refused.add(site)
      if (held === null || typeof held === 'string') return { download: { site, allowed: false } }
      const result = signal.aborted || !may(held.grant, site) ? 'changed' : await press()
      const allowed = result === 'unconfirmed' ? null : result === 'pressed'

      return { grant: held.grant, download: { site, allowed } }
    } finally {
      close()
    }
  }
}
