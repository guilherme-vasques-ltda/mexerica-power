// A runtime over a real WebSocket that says which model its session is on, and keeps what it is sent.
export const FREE = 'opencode/big-pickle'
export const PAID = 'anthropic/claude-opus-5-6'

type Frame = {
  id?: number
  method?: string
  params?: { prompt?: unknown; restore?: unknown; value?: unknown }
}

/** What a request the runtime refuses answers. */
class Refused extends Error {}

const modelOption = (value: string, listed: readonly string[]) => ({
  id: 'model',
  name: 'Model',
  category: 'model',
  type: 'select',
  currentValue: value,
  options: listed.map((id) => ({ value: id, name: id })),
})

export function startRuntime() {
  const state: {
    model?: string
    running: boolean
    working?: Promise<void>
    /** What the session offers. */
    listed: string[]
    /** How the provider refuses each model it does not serve. */
    refuses: Record<string, string>
  } = {
    model: FREE,
    listed: [FREE, PAID],
    refuses: {},
    running: true,
  }
  const calls: string[] = []
  const prompted: string[] = []
  const results: Record<string, (params: Frame['params']) => object | Promise<object>> = {
    initialize: () => ({
      protocolVersion: 1,
      agentCapabilities: {
        _meta: { 'dev.openab/permissionRelay': true, 'dev.openab/sessionAuthority': 2 },
      },
    }),
    'session/new': () => ({ sessionId: `s_${crypto.randomUUID()}` }),
    'session/resume': () => ({ _meta: { 'dev.openab/sessionAlive': true } }),
    'session/state': () => ({
      schemaVersion: 2,
      epoch: 'runtime',
      revision: 1,
      state: state.working ? 'active' : 'dormant',
      phase: state.working ? 'working' : 'dormant',
      label: 'Ready',
      tools: [],
      actions: { send: !state.working, cancel: false, steer: Boolean(state.working) },
    }),
    'session/config_options': () => ({
      configOptions: state.model ? [modelOption(state.model, state.listed)] : [],
    }),
    'session/set_config_option': (params) => {
      state.model = String(params?.value)

      return { configOptions: [modelOption(state.model, state.listed)] }
    },
    'session/steer': (params) => {
      prompted.push(JSON.stringify(params?.prompt))

      return { outcome: 'injected' }
    },
    'session/prompt': async (params) => {
      const refusal = state.refuses[state.model ?? '']

      if (refusal) throw new Refused(refusal)
      prompted.push(JSON.stringify(params?.prompt))
      await state.working

      return { stopReason: 'end_turn' }
    },
  }
  const gateway = Bun.serve({
    port: 0,
    fetch: (req, server) => (server.upgrade(req) ? undefined : new Response(null, { status: 400 })),
    websocket: {
      async message(ws, raw) {
        const { id, method = '', params } = JSON.parse(String(raw)) as Frame
        const name = method.replace('_openab/', '')
        const answer = (body: object) => {
          ws.send(JSON.stringify({ jsonrpc: '2.0', id, ...body }))
        }

        if (typeof id !== 'number') return
        calls.push(name)
        if (name === 'session/config_options' && !state.running && !params?.restore)
          return answer({ error: { code: -32004, message: 'Session not running' } })
        const result = results[name]

        if (result)
          try {
            answer({ result: await result(params) })
          } catch (error) {
            if (!(error instanceof Refused)) throw error
            answer({ error: { code: -32603, message: `Internal error: ${error.message}` } })
          }
        else answer({ error: { code: -32601, message: 'Method not found' } })
      },
    },
  })

  return {
    state,
    calls,
    prompted,
    endpoint: {
      url: `ws://127.0.0.1:${String(gateway.port)}/acp`,
      authKey: 'fixture',
      provider: 'opencode' as const,
      runtimeId: 'runtime',
    },
    stop: () => gateway.stop(true),
  }
}
