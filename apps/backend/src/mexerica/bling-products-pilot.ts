import { z } from 'zod'

const id = z.number().int().positive().max(Number.MAX_SAFE_INTEGER)
const name = z.string().trim().min(1).max(120)
const productAction = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('get'), id }),
  z.strictObject({ action: z.literal('create'), name }),
  z.strictObject({ action: z.literal('rename'), id, name }),
  z.strictObject({ action: z.literal('delete'), id }),
])

type Binding = Readonly<{ teamId: string; botId: string; connectionId: string }>
type ProductRequest =
  | { method: 'GET' | 'DELETE'; path: `/produtos/${string}` }
  | {
      method: 'POST'
      path: '/produtos'
      body: { nome: string; tipo: 'P'; formato: 'S'; situacao: 'I' }
    }
  | { method: 'PATCH'; path: `/produtos/${string}`; body: { nome: string } }

type Authorization = Readonly<{
  binding: Binding
  service: 'bling'
  operation: z.infer<typeof productAction>['action']
  effect: 'read' | 'create' | 'edit' | 'delete'
}>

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
  authorizeAndDispatch: (
    authorization: Authorization,
    dispatch: () => Promise<ProviderResponse>,
  ) => Promise<ProviderResponse | undefined>
  send: (binding: Binding, request: ProductRequest) => Promise<ProviderResponse>
}

const productResponse = z.object({ data: z.object({ id, nome: name }) })
const mutationResponse = z.object({ data: z.object({ id }) })

function planProductRequest(operation: z.infer<typeof productAction>): {
  request: ProductRequest
  effect: Authorization['effect']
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

  if (!parsed.success || !binding.teamId || !binding.botId || !binding.connectionId) {
    return { ok: false, reason: 'unsupported-input' }
  }

  const operation = parsed.data
  const { request, effect, expectedStatus } = planProductRequest(operation)

  const bound = Object.freeze({
    teamId: binding.teamId,
    botId: binding.botId,
    connectionId: binding.connectionId,
  })
  let response: ProviderResponse | undefined

  try {
    response = await ports.authorizeAndDispatch(
      { binding: bound, service: 'bling', operation: operation.action, effect },
      () => ports.send(bound, request),
    )
  } catch {
    return { ok: false, reason: 'dispatch-failed' }
  }
  if (!response) return { ok: false, reason: 'denied' }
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
