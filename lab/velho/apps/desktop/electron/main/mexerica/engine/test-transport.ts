import assert from 'node:assert/strict'

import type { engineTransport } from './transport.ts'

type Fields = Record<string, unknown>
export type Credentials = { NUPHOS_TOKEN: string; MEXERICA_AI_TOKEN?: string }
type Reply = { id: number; result?: Fields; error?: Fields }
type Update = {
  method: string
  params: {
    sessionId: string
    update?: { content?: { text?: string }; snapshot?: Fields; usage?: Fields }
  }
}

export function metadata(credentials: Credentials, team = 'team') {
  return {
    'dev.openab/credentials': credentials,
    'ai.nuphos/session': {
      env: {
        NUPHOS_SESSION_ID: 'bot',
        NUPHOS_TEAM_ID: team,
        NUPHOS_BACKEND_URL: 'https://ignored.invalid',
        ...credentials,
      },
      systemPrompt: '[Mexerica chat v1]\nUse short replies.',
    },
  }
}

export function legacyPlanReply(params: unknown) {
  if (typeof params !== 'object' || !params || !('name' in params)) return
  if (params.name !== 'engine_plan_capabilities') return
  assert.deepEqual(params, { name: params.name, arguments: { versions: [1] } })

  return Response.json({
    jsonrpc: '2.0',
    id: 1,
    result: {
      isError: true,
      content: [{ type: 'text', text: `Unknown tool: ${params.name}` }],
    },
  })
}

export function message(sessionId: string, text: string, meta: Fields) {
  return {
    sessionId,
    prompt: [{ type: 'text', text }],
    _meta: {
      'dev.openab/sessionMeta': meta,
      'ai.nuphos/acknowledgePrompt': true,
      'dev.openab/mcpServers': [{ name: 'other', url: 'https://ignored.invalid' }],
    },
  }
}

export async function connect(
  transport: Pick<ReturnType<typeof engineTransport>, 'open'>,
  instance: string,
  purpose: 'transport' | 'control' = 'transport',
) {
  const socket = transport.open(purpose, instance)
  const pending = new Map<number, (reply: Reply) => void>()
  const updates: Update[] = []
  let id = 0

  assert.ok(socket)
  await new Promise<void>((resolve, reject) => {
    socket.addEventListener('open', () => resolve())
    socket.addEventListener('close', () => reject(new Error('Engine not available')))
  })
  socket.addEventListener('message', ({ data }) => {
    const frame = JSON.parse(String(data)) as Update & Reply

    if (frame.method) updates.push(frame)
    else {
      pending.get(frame.id)?.(frame)
      pending.delete(frame.id)
    }
  })
  const call = (method: string, params: Fields) =>
    new Promise<Reply>((resolve) => {
      id++
      pending.set(id, resolve)
      socket.send(JSON.stringify({ jsonrpc: '2.0', method, id, params }))
    })
  const get = async (method: string, params: Fields) => {
    const reply = await call(method, params)

    assert.ok(reply.result, 'Expected a successful reply')

    return reply.result
  }
  const options = await get('initialize', { protocolVersion: 1 })

  assert.deepEqual(options.agentCapabilities, {
    _meta: {
      'dev.openab/permissionRelay': true,
      'dev.openab/sessionAuthority': 2,
      'dev.openab/credentialRefresh': true,
      'ai.mexerica/toollessTurn': 1,
      'ai.mexerica/replyDecision': 1,
    },
  })

  return { get, call, updates, socket }
}
