import { z } from 'zod'

import { connectionRef } from './connection-policy'
import { authorizeConnectionDispatch } from './connection-policy-store'

import type { ConnectionEffect } from './connection-policy'
import type { ConnectionPair, ConnectionPolicyStore } from './connection-policy-store'

import { AppError } from '@/lib/errors'

const id = z.number().int().positive().max(Number.MAX_SAFE_INTEGER)
const name = z.string().trim().min(1).max(120)
const productAction = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('get'), id }),
  z.strictObject({ action: z.literal('create'), name }),
  z.strictObject({ action: z.literal('rename'), id, name }),
  z.strictObject({ action: z.literal('delete'), id }),
])

type Binding = Readonly<ConnectionPair & { service: string }>
type ProductRequest =
  | { method: 'GET' | 'DELETE'; path: `/produtos/${string}` }
  | {
      method: 'POST'
      path: '/produtos'
      body: { nome: string; tipo: 'P'; formato: 'S'; situacao: 'I' }
    }
  | { method: 'PATCH'; path: `/produtos/${string}`; body: { nome: string } }

type ProviderResponse = { status: number; body?: unknown }
type PilotResult =
  | { ok: true; data: { id: number; nome?: string } }
  | {
      ok: false
      reason:
        | 'unsupported-input'
        | 'dispatch-failed'
        | 'denied'
        | 'provider-rejected'
        | 'invalid-response'
    }
type PilotPorts = {
  policyStore?: ConnectionPolicyStore
  send: (binding: Binding, request: ProductRequest) => Promise<ProviderResponse>
}

const productResponse = z.object({ data: z.object({ id, nome: name }) })
const mutationResponse = z.object({ data: z.object({ id }) })

function planProductRequest(operation: z.infer<typeof productAction>): {
  request: ProductRequest
  effect: ConnectionEffect
  expectedStatus: number
} {
  switch (operation.action) {
    case 'get':
      return {
        request: { method: 'GET', path: `/produtos/${String(operation.id)}` },
        effect: 'read',
        expectedStatus: 200,
      }
    case 'create':
      return {
        request: {
          method: 'POST',
          path: '/produtos',
          body: { nome: operation.name, tipo: 'P', formato: 'S', situacao: 'I' },
        },
        effect: 'create',
        expectedStatus: 201,
      }
    case 'rename':
      return {
        request: {
          method: 'PATCH',
          path: `/produtos/${String(operation.id)}`,
          body: { nome: operation.name },
        },
        effect: 'edit',
        expectedStatus: 200,
      }
    case 'delete':
      return {
        request: { method: 'DELETE', path: `/produtos/${String(operation.id)}` },
        effect: 'delete',
        expectedStatus: 204,
      }
  }
}

export async function executeBlingProductsPilot(
  binding: Binding,
  input: unknown,
  ports: PilotPorts,
): Promise<PilotResult> {
  const parsed = productAction.safeParse(input)
  const connection = connectionRef.safeParse(binding.connection)

  if (
    !parsed.success ||
    binding.service !== 'bling' ||
    !binding.teamId ||
    !binding.botId ||
    !connection.success
  ) {
    return { ok: false, reason: 'unsupported-input' }
  }

  const operation = parsed.data
  const { request, effect, expectedStatus } = planProductRequest(operation)

  const bound = Object.freeze({
    teamId: binding.teamId,
    botId: binding.botId,
    connection: connection.data.key,
    service: binding.service,
  })
  let response: ProviderResponse

  try {
    response = await authorizeConnectionDispatch(
      bound,
      { effects: [effect], verified: true },
      () => ports.send(bound, request),
      ports.policyStore,
    )
  } catch (error) {
    if (error instanceof AppError && error.code === 'connection_policy_denied') {
      return { ok: false, reason: 'denied' }
    }

    return { ok: false, reason: 'dispatch-failed' }
  }
  if (response.status !== expectedStatus) return { ok: false, reason: 'provider-rejected' }
  if (operation.action === 'delete') return { ok: true, data: { id: operation.id } }

  const result = (operation.action === 'get' ? productResponse : mutationResponse).safeParse(
    response.body,
  )

  if (!result.success || ('id' in operation && result.data.data.id !== operation.id)) {
    return { ok: false, reason: 'invalid-response' }
  }

  return { ok: true, data: result.data.data }
}
