import { randomUUID } from 'node:crypto'

import { onPage } from '../../main/local-runtime/browser-page.ts'

import { pageProgram } from './page.ts'
import { validSteps } from './steps.ts'

import type { BrowserCall } from '../../main/local-runtime/browser-stream.ts'
import type { PageEntry, PageReply, PageRequest, PageSnapshot } from './page.ts'
import type { BrowserStep } from './steps.ts'
import type { WebContents } from 'electron'

type Reading = PageSnapshot & {
  scope: string
  revision: string
  validUntil: number
  consumed: boolean
}
type Approval = (description: string, action: 'click' | 'fill' | 'select') => Promise<boolean>
const readings = new WeakMap<WebContents, Reading>()
const pending = new WeakMap<WebContents, symbol>()
const STALE = 'This reading expired or the page changed. Use look again.'

/** Revoke an outstanding approval and every reference, even across a quick pause/resume. */
export function forgetPage(contents: WebContents) {
  pending.delete(contents)
  readings.delete(contents)
}

function projection(current: Reading, previous?: Reading) {
  const { origin, revision, truncated, entries } = current
  const base = { revision, origin, truncated }

  if (previous?.documentId === current.documentId && previous.origin === origin) {
    const old = new Map(previous.entries.map((item) => [item.ref, JSON.stringify(item)]))
    const changed = entries.filter((item) => old.get(item.ref) !== JSON.stringify(item))
    const fresh = new Set(entries.map((item) => item.ref))
    const removed = [...old.keys()].filter((ref) => !fresh.has(ref))
    const delta = { since: previous.revision, changed, removed }

    if (JSON.stringify(delta).length < JSON.stringify(entries).length) return { ...base, ...delta }
  }

  return { ...base, entries }
}

function targetOf(entries: PageEntry[], step: BrowserStep) {
  if (step.kind === 'scroll') return
  const target = entries.find((entry) => entry.ref === step.ref)

  if (!target || target.disabled) throw new Error(STALE)
  if (step.kind === 'click' && !['button', 'link', 'radio', 'checkbox'].includes(target.role))
    throw new Error(STALE)
  if (step.kind === 'fill' && target.role !== 'textbox') throw new Error(STALE)
  if (step.kind === 'select' && !target.options?.includes(step.text)) throw new Error(STALE)

  return target
}

/** Only this module supplies the script. The device tunnel carries typed data. */
async function runInPage(contents: WebContents, request: PageRequest): Promise<PageReply> {
  const result = await onPage<PageReply>(
    contents,
    contents.executeJavaScriptInIsolatedWorld(1001, [
      { code: pageProgram(request) },
    ]) as Promise<PageReply>,
    { ms: 5000, untilNavigation: true },
  ).catch(() => null)

  if (!result)
    throw new Error('Page unavailable. The last action may have happened. Check before retrying.')
  if ('error' in result) throw new Error(result.error)

  return result
}

function confirmStep(
  step: BrowserStep,
  target: PageEntry | undefined,
  origin: string,
  approve: Approval,
) {
  if (step.kind === 'scroll') return Promise.resolve(true)
  if (!target) throw new Error(STALE)
  const description = [
    origin,
    target.name,
    target.destination,
    step.kind === 'click' ? undefined : JSON.stringify(step.text),
  ]
    .filter(Boolean)
    .join('\n')

  return approve(description, step.kind)
}

async function act(
  contents: WebContents,
  call: BrowserCall,
  previous: Reading | undefined,
  check: () => void,
  approve: Approval,
) {
  if (!previous || previous.consumed || previous.revision !== call.revision) throw new Error(STALE)
  if (!validSteps(call.steps)) throw new Error('Invalid steps. Use 1–5 steps and click last.')
  previous.consumed = true
  // Check every proposed target before asking for the first approval.
  const targets = call.steps.map((step) => targetOf(previous.entries, step))
  const steps: string[] = []

  for (const [i, step] of call.steps.entries()) {
    check()
    const accepted = await confirmStep(step, targets[i], previous.origin, approve)

    check()
    if (!accepted) return { steps, stopped: 'refused' }
    if (Date.now() >= previous.validUntil) return { steps, stopped: 'expired' }
    try {
      const response = await runInPage(contents, { op: 'apply', revision: previous.revision, step })

      check()
      if (!('status' in response)) throw new Error(STALE)
      steps.push(response.status)
      if (response.status === 'uncertain') break
    } catch (error) {
      check()

      return {
        steps,
        stopped: error instanceof Error ? error.message : STALE,
        verifyBeforeRetry: true,
      }
    }
  }

  return { steps, verifyBeforeRetry: true }
}

async function read(
  contents: WebContents,
  call: BrowserCall,
  previous: Reading | undefined,
  check: () => void,
  scope: string,
) {
  if (call.action !== 'look' && call.action !== 'verify') throw new Error('Invalid action.')
  const expected = typeof call.expected === 'string' ? call.expected.trim() : ''

  if (call.action === 'verify' && (!expected || expected.length > 160))
    throw new Error('Provide visible confirmation text to verify.')
  readings.delete(contents)
  const revision = randomUUID()
  const result = await runInPage(contents, { op: 'look', revision })

  check()
  if (!('entries' in result)) throw new Error(STALE)
  if (call.action === 'verify') {
    const evidence = result.entries.find(
      (entry) => entry.role === 'text' && entry.name === expected,
    )

    return {
      origin: result.origin,
      matched: Boolean(evidence),
      evidence: evidence?.name,
      truncated: result.truncated,
    }
  }
  const current = {
    ...result,
    scope,
    revision,
    validUntil: Date.now() + 120_000,
    consumed: false,
  }

  readings.set(contents, current)

  return projection(current, call.turn && call.since === previous?.revision ? previous : undefined)
}

export async function runStructured(
  contents: WebContents,
  call: BrowserCall,
  allowed: () => boolean,
  approve: Approval,
): Promise<unknown> {
  if (pending.has(contents)) throw new Error('Another browser action is pending.')
  const lease = Symbol('browser action')
  const scope = JSON.stringify([call.team, call.session, call.botId, call.turn])
  const previous = readings.get(contents)
  const check = () => {
    if (
      pending.get(contents) !== lease ||
      call.signal?.aborted ||
      contents.isDestroyed() ||
      !allowed()
    ) {
      throw new Error('Browser access ended. Wait for explicit return, then check the site.')
    }
  }

  pending.set(contents, lease)
  try {
    check()
    const fresh =
      previous?.scope === scope && Date.now() < previous.validUntil ? previous : undefined

    return call.action === 'act'
      ? await act(contents, call, fresh, check, approve)
      : await read(contents, call, fresh, check, scope)
  } finally {
    if (pending.get(contents) === lease) pending.delete(contents)
  }
}
