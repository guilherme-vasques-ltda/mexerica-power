import { createHash } from 'node:crypto'

import { requireValue } from './provider.ts'

import type { Request } from './provider.ts'

export async function verifyListing(
  send: Request,
  resource: string,
  access: string,
  current: () => Promise<void>,
) {
  const auth = { resource, access }
  const post = async (method: string, id?: number, params?: unknown) => {
    await current()
    const reply = await send(
      resource,
      { jsonrpc: '2.0', method, id, params },
      id === undefined,
      auth,
    )

    if (id === undefined) return {}
    requireValue(
      reply.jsonrpc === '2.0' &&
        reply.id === id &&
        !('error' in reply) &&
        reply.result &&
        typeof reply.result === 'object',
    )

    return reply.result as Record<string, unknown>
  }
  const init = await post('initialize', 1, {
    protocolVersion: '2025-03-26',
    capabilities: {},
    clientInfo: { name: 'Mexerica', version: '1' },
  })

  requireValue(init.protocolVersion === '2025-03-26')
  await post('notifications/initialized')
  const { tools, nextCursor } = await post('tools/list', 2)

  requireValue(
    !nextCursor &&
      Array.isArray(tools) &&
      tools.length > 0 &&
      tools.every(
        (tool: unknown) =>
          typeof tool === 'object' &&
          tool &&
          'name' in tool &&
          typeof tool.name === 'string' &&
          tool.name.length > 0,
      ),
  )

  return createHash('sha256').update(JSON.stringify(tools)).digest('hex')
}
