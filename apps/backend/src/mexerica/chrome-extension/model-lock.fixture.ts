// A runtime over a real WebSocket that says which model its session is on, and keeps what it is sent.
export const FREE = 'opencode/big-pickle'
export const PAID = 'opencode/claude-opus-5-6'

type Frame = { id?: number; method?: string; params?: { prompt?: unknown; restore?: unknown } }

const modelOption = (value: string) => ({
  id: 'model',
  name: 'Model',
  category: 'model',
  type: 'select',
  currentValue: value,
  options: [FREE, PAID].map((id) => ({ value: id, name: id })),
})

export function startRuntime() {
  const state: { model?: string; running: boolean } = { model: FREE, running: true }
  const calls: string[] = []
  const prompted: string[] = []
  const results: Record<string, (params: Frame['params']) => object> = {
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
      state: 'dormant',
      phase: 'dormant',
      label: 'Ready',
      tools: [],
      actions: { send: true, cancel: false, steer: false },
    }),
    'session/config_options': () => ({
      configOptions: state.model ? [modelOption(state.model)] : [],
    }),
    'session/prompt': (params) => {
      prompted.push(JSON.stringify(params?.prompt))

      return { stopReason: 'end_turn' }
    },
  }
  const gateway = Bun.serve({
    port: 0,
    fetch: (req, server) => (server.upgrade(req) ? undefined : new Response(null, { status: 400 })),
    websocket: {
      message(ws, raw) {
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

        if (result) answer({ result: result(params) })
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
