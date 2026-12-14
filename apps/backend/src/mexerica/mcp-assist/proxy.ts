import { createHash, randomBytes } from 'node:crypto'

import { z } from 'zod'

import { pinnedFetch } from '@/lib/net/safe-outbound'

import { readUniqueMcpMessages } from '../connection-policy-mcp'

import { ASSISTED_MCP, grantSchema } from './contract'
import { liveGrant } from './live'
import { resolveRead, reviewedProfiles } from './read-profile'

import type { Grant } from './contract'
import type { ReadProfile } from './read-profile'
import type { AgentRef } from '@/lib/agents/identity'

export type { Grant }
export type Challenge = Grant & {
  executionId: string
  nonce: string
  deadline: number
  actionHash: string
}
export type Use = Grant & { executionId: string; signal: AbortSignal }
type Reply = { nonce: string; access: string; expiresAt: number }
export type DeviceChannel = {
  active(use: Use): Promise<boolean>
  confirm(use: Use, actionHash: string): Promise<boolean>
  challenge(request: Challenge, signal: AbortSignal): Promise<Reply>
}
type Lab = DeviceChannel & { fetch: typeof pinnedFetch; profiles: readonly ReadProfile[] }

function demand(ok: unknown): asserts ok {
  if (!ok) throw new Error('MCP access unavailable')
}

export function toolFingerprint(tools: unknown) {
  return createHash('sha256').update(JSON.stringify(tools)).digest('hex')
}

const sameGrant = (use: Use, grant: Grant) => {
  const { executionId, signal, ...fields } = use
  const url = URL.parse(grant.resource)

  return Boolean(
    executionId &&
    !signal.aborted &&
    grantSchema.safeParse(grant).success &&
    url?.protocol === 'https:' &&
    !url.username &&
    !url.password &&
    !url.search &&
    !url.hash &&
    url.origin === grant.issuer &&
    url.href === grant.resource &&
    new Set(grant.scopes).size === grant.scopes.length &&
    JSON.stringify(grantSchema.parse(fields)) === JSON.stringify(grantSchema.parse(grant)),
  )
}

const command = z.strictObject({
  jsonrpc: z.literal('2.0'),
  id: z.union([z.string().min(1).max(128), z.number().int()]),
  method: z.literal('tools/call'),
  params: z.strictObject({
    name: z.string().min(1).max(128),
    arguments: z.record(z.unknown()).optional(),
  }),
})

async function readJson(response: Response, access: string) {
  if (
    !response.ok ||
    response.redirected ||
    !response.headers.get('content-type')?.toLowerCase().startsWith('application/json')
  ) {
    await response.body?.cancel()
    throw new Error('MCP request refused')
  }
  const reader = response.body?.getReader()

  demand(reader)
  const chunks: Uint8Array[] = []
  let size = 0

  try {
    for (;;) {
      const { done, value } = await reader.read()

      if (done) break
      demand(value instanceof Uint8Array)
      size += value.byteLength
      demand(size <= 524288)
      chunks.push(value)
    }
  } finally {
    await reader.cancel()
  }
  const text = Buffer.concat(chunks).toString('utf8')
  const parsed = readUniqueMcpMessages(Buffer.from(text))

  demand(parsed && !parsed.batch && parsed.messages.length === 1)
  const data = parsed.messages[0]

  demand(!text.includes(access) && !JSON.stringify(data).includes(access))

  return z
    .object({
      jsonrpc: z.literal('2.0'),
      id: z.union([z.string(), z.number()]),
      result: z.record(z.unknown()),
      error: z.never().optional(),
    })
    .parse(data)
}

async function withDevice(use: Use, grant: Grant, raw: string, channel: Lab) {
  demand(sameGrant(use, grant) && Buffer.byteLength(raw) <= 256 * 1024)
  const parsed = readUniqueMcpMessages(Buffer.from(raw))

  demand(parsed && !parsed.batch && parsed.messages.length === 1)
  const { id, params } = command.parse(parsed.messages[0])
  const profile = resolveRead(grant, params.name, channel.profiles)

  demand(profile && (await channel.active(use)))
  const body = JSON.stringify({
    jsonrpc: '2.0',
    id,
    method: 'tools/call',
    params: {
      name: profile.name,
      arguments: profile.arguments(params.arguments ?? {}),
    },
  })
  const hash = toolFingerprint([
    'mcp-read-v1',
    grant.id,
    grant.profile,
    grant.revision,
    grant.fingerprint,
    grant.userId,
    grant.teamId,
    grant.deviceId,
    grant.botId,
    grant.sessionId,
    grant.requestId,
    grant.resource,
    grant.issuer,
    grant.scopes,
    use.executionId,
    body,
  ])

  demand(await channel.confirm(use, hash))
  const signal = AbortSignal.any([use.signal, AbortSignal.timeout(20_000)])
  const nonce = randomBytes(32).toString('hex')
  const deadline = Date.now() + 20_000
  const challenge = { ...grant, nonce, executionId: use.executionId, deadline, actionHash: hash }
  const reply = await Promise.race([
    channel.challenge(challenge, signal),
    new Promise<never>((_, reject) => {
      signal.addEventListener(
        'abort',
        () => {
          reject(new Error('MCP request expired'))
        },
        {
          once: true,
        },
      )
    }),
  ])

  try {
    demand(
      reply.nonce === nonce &&
        Number.isSafeInteger(reply.expiresAt) &&
        reply.expiresAt <= Date.now() + 900_000 &&
        /^[\x21-\x7e]{1,8192}$/u.test(reply.access),
    )
    let session: string | undefined
    const send = async (message: {
      jsonrpc: string
      method: string
      id?: number | string
      params?: unknown
    }) => {
      demand(await channel.active(use))
      demand(!signal.aborted && Date.now() < Math.min(reply.expiresAt, deadline))
      const response = await channel.fetch(grant.resource, {
        method: 'POST',
        signal,
        body: message.method === 'tools/call' ? body : JSON.stringify(message),
        headers: {
          'content-type': 'application/json',
          accept: 'application/json, text/event-stream',
          authorization: `Bearer ${reply.access}`,
          ...(session ? { 'mcp-session-id': session } : {}),
          ...(message.method === 'initialize' ? {} : { 'mcp-protocol-version': '2025-03-26' }),
        },
      })

      if (message.method === 'initialize') {
        session = response.headers.get('mcp-session-id') ?? undefined
        demand(!session || /^[\x21-\x7e]{1,512}$/u.test(session))
      }
      if (message.method === 'notifications/initialized') {
        await response.body?.cancel()
        demand(response.ok && !response.redirected)

        return { id: 0, result: {} as Record<string, unknown> }
      }
      const result = await readJson(response, reply.access)

      demand(!signal.aborted && (await channel.active(use)))

      return result
    }
    const initialized = await send({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: {
        protocolVersion: '2025-03-26',
        capabilities: {},
        clientInfo: { name: 'Mexerica', version: '1' },
      },
    })

    demand(initialized.id === 1 && initialized.result.protocolVersion === '2025-03-26')
    await send({ jsonrpc: '2.0', method: 'notifications/initialized' })
    const list = await send({ jsonrpc: '2.0', id: 2, method: 'tools/list' })
    const tools = list.result.tools

    demand(
      list.id === 2 &&
        Array.isArray(tools) &&
        !list.result.nextCursor &&
        toolFingerprint(tools) === grant.fingerprint &&
        tools.filter(
          (item: unknown) => z.object({ name: z.literal(profile.name) }).safeParse(item).success,
        ).length === 1,
    )
    const result = await send({ jsonrpc: '2.0', method: 'tools/call', id })

    demand(result.id === id && !result.result.isError)

    return { jsonrpc: '2.0', id, result: profile.project(result.result) }
  } finally {
    reply.access = ''
  }
}

export async function assistedCall(use: Use, grant: Grant, raw: string, lab?: Lab) {
  try {
    demand(lab)

    return await withDevice(use, grantSchema.parse(grant), raw, lab)
  } catch {
    throw new Error('MCP access unavailable')
  }
}

export function assistedProxy(agent: AgentRef, channel: DeviceChannel) {
  if (!ASSISTED_MCP) return null

  return (use: Use, grant: Grant, raw: string) =>
    assistedCall(use, grant, raw, {
      active: async (scope) =>
        (await channel.active(scope)) && (await liveGrant(agent, scope, grant)),
      profiles: reviewedProfiles,
      confirm: (scope, hash) => channel.confirm(scope, hash),
      challenge: (question, signal) => channel.challenge(question, signal),
      fetch: pinnedFetch,
    })
}
