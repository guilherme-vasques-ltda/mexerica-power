// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { z } from 'zod'

import {
  blockedUrlReason,
  OutboundBlockedError,
  pinnedRequest,
  resolvePublicTarget,
} from '../../lib/net/safe-outbound'

import { Blocked, Rejected } from './adapter'
import { id, input, mutation, parse, remoteInput, requireValid, summary } from './rest-shared'

import type { Adapter, Remote, Target } from './adapter'
import type { HostLookup } from '../../lib/net/safe-outbound'

type Transport = (url: string, init: RequestInit) => Promise<Response>
/** One call to the core at `base` (the person's address with `/v1`). */
export type CoreRequest = (
  base: string,
  token: string,
  path: string,
  method?: string,
  body?: unknown,
) => Promise<unknown>

const workspace = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/
const harness = /^[a-z0-9][a-z0-9-]{0,39}$/
const pageSize = 256
const pages = 4
const accepted = z.object({ session_id: id })
const request = z.object({ state: z.string().max(80).nullable() })
const events = z.object({
  events: z
    .array(
      z.object({
        sequence: z.number().int().nonnegative(),
        session_id: z.string().max(200).optional(),
        kind: z.string().max(80),
        data: z.unknown(),
      }),
    )
    .max(pageSize),
})
const statuses = new Map<string, Remote['status']>([
  ['accepted', 'running'],
  ['delivered', 'running'],
  ['completed', 'completed'],
  ['interrupted', 'stopped'],
  ['cancelled', 'stopped'],
  ['failed', 'failed'],
])
const ended = new Set([
  'completed',
  'interrupted',
  'cancelled',
  'failed',
  'unknown',
  'unknown_after_restart',
])
const textLimit = 16_000
const incomplete = '\n[resposta incompleta: o registro passou do limite lido]'
const unreadable = '[resposta indisponível: não foi possível ler o registro]'

/** Resolve, refuse private answers and pin the connection; a redirect comes back unfollowed. */
export function cloudroomTransport(lookup?: HostLookup): Transport {
  return async (raw, init) => {
    let target

    try {
      target = await resolvePublicTarget(raw, lookup)
    } catch (error) {
      if (error instanceof OutboundBlockedError && error.status === 400)
        throw new Blocked('Endereço do serviço bloqueado.')
      throw new Error('Endereço do serviço indisponível.', { cause: error })
    }
    const headers = new Headers(init.headers)

    headers.set('accept-encoding', 'identity')

    return await pinnedRequest({
      url: new URL(raw),
      method: init.method ?? 'GET',
      headers,
      ...(typeof init.body === 'string' ? { body: init.body } : {}),
      ...(init.signal ? { signal: init.signal } : {}),
      target,
    })
  }
}

function base(target: Target): string {
  const raw = target.endpoint ?? ''

  requireValid(URL.canParse(raw))
  const url = new URL(raw)

  requireValid(
    url.protocol === 'https:' &&
      !url.username &&
      !url.password &&
      !url.search &&
      !url.hash &&
      !raw.includes('?') &&
      !raw.includes('#'),
  )
  if (blockedUrlReason(url.href)) throw new Blocked('Endereço do serviço bloqueado.')

  let path = url.pathname

  while (path.endsWith('/')) path = path.slice(0, -1)

  return `${url.origin}${path}/v1`
}

function check(target: Target): string {
  requireValid(target.provider === 'cloudroom')
  requireValid(workspace.test(target.project))
  requireValid(target.agent === undefined || harness.test(target.agent))
  requireValid(
    target.organization === undefined &&
      target.captain === undefined &&
      target.acuLimit === undefined &&
      target.branch === undefined &&
      target.host === undefined,
  )

  return base(target)
}

function work(prompt: string, requestId: string): void {
  input(prompt, requestId)
  requireValid(requestId.length <= 48 && new TextEncoder().encode(prompt).length <= 32_768)
}

function same(data: unknown, session: string): void {
  if (parse(accepted, data).session_id !== session) throw new Error('Sessão divergente.')
}

function text(data: unknown): string {
  if (typeof data !== 'object' || data === null) return ''
  const { delta, text: value } = data as { delta?: unknown; text?: unknown }

  if (typeof delta === 'string') return delta

  return typeof value === 'string' ? value : ''
}

/** Where a record moves this turn: it starts on its own delivery and ends on its own end or another turn's start. */
function turn(kind: string, data: unknown, runId: string | undefined): 'start' | 'end' | undefined {
  if ((kind !== 'receipt' && kind !== 'state') || typeof data !== 'object' || data === null)
    return undefined
  const { request_id: request, state } = data as { request_id?: unknown; state?: unknown }

  if (typeof request !== 'string') return undefined
  if (request !== runId) return kind === 'state' || state !== 'accepted' ? 'end' : undefined
  if (kind !== 'receipt' || state === 'accepted') return undefined

  return typeof state === 'string' && ended.has(state) ? 'end' : 'start'
}

export function createCloudroom(call: CoreRequest): Adapter {
  async function reply(root: string, token: string, remote: Remote): Promise<string | undefined> {
    let after = 0
    let found = false
    let out = ''

    for (let page = 0; page < pages; page++) {
      const { events: records } = parse(
        events,
        await call(root, token, `/sessions/${remote.id}/events?after=${String(after)}`),
      )

      for (const record of records) {
        if (record.sequence <= after || (record.session_id && record.session_id !== remote.id))
          throw new Error('Registro divergente.')
        after = record.sequence
        const step = turn(record.kind, record.data, remote.runId)

        if (step === 'start') found = true
        else if (step === 'end' && found) return summary(out, token)
        else if (found && record.kind === 'text_delta')
          out = (out + text(record.data)).slice(0, textLimit)
      }
      if (records.length < pageSize) return found ? summary(out, token) : undefined
    }

    return summary(out + incomplete, token)
  }

  return {
    validate: (target) => {
      check(target)
    },
    async verify(target, token) {
      const root = check(target)

      parse(z.object({}).passthrough(), await call(root, token, '/capabilities?models=false'))

      return 'Cloudroom: credencial válida. O espaço de trabalho e o agente serão verificados no envio.'
    },
    async launch(target, token, prompt, requestId) {
      const root = check(target)

      work(prompt, requestId)
      const session = `cr_${requestId}`
      const run = `${requestId}_p`

      return mutation(
        async () => {
          same(
            await call(root, token, '/sessions', 'POST', {
              request_id: requestId,
              workspace: target.project,
              ...(target.agent ? { harness: target.agent } : {}),
            }),
            session,
          )
          same(
            await call(root, token, `/sessions/${session}/prompts`, 'POST', {
              request_id: run,
              text: prompt,
            }),
            session,
          )

          return { id: session, runId: run, status: 'running' }
        },
        { id: session, runId: run, status: 'unknown' },
      )
    },
    async status(target, token, remote, includeResult) {
      const root = check(target)

      remoteInput(remote, true)
      const { state } = parse(
        request,
        await call(root, token, `/sessions/${remote.id}/requests/${String(remote.runId)}`),
      )
      const status = statuses.get(state ?? '') ?? 'unknown'
      const result = includeResult
        ? await reply(root, token, remote).catch((error: unknown) => {
            if (error instanceof Rejected) throw error

            return unreadable
          })
        : undefined

      return {
        id: remote.id,
        runId: remote.runId,
        status,
        ...(result === undefined ? {} : { summary: result }),
      }
    },
    async followUp(target, token, remote, prompt, requestId) {
      const root = check(target)

      remoteInput(remote)
      work(prompt, requestId)

      return mutation(
        async () => {
          same(
            await call(root, token, `/sessions/${remote.id}/prompts`, 'POST', {
              request_id: requestId,
              text: prompt,
            }),
            remote.id,
          )

          return { id: remote.id, runId: requestId, status: 'running' }
        },
        { id: remote.id, runId: requestId, status: 'unknown' },
      )
    },
    async stop(target, token, remote) {
      const root = check(target)

      remoteInput(remote, true)

      return mutation(async () => {
        same(
          await call(root, token, `/sessions/${remote.id}/interrupt`, 'POST', {
            request_id: `${String(remote.runId)}_stop`,
            target_request_id: remote.runId,
          }),
          remote.id,
        )

        return { id: remote.id, runId: remote.runId, status: 'unknown' }
      }, remote)
    },
  }
}
