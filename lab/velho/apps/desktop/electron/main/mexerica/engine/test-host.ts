import { createHash } from 'node:crypto'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { mock } from 'node:test'

import { enginePackage, engineProvider, engineVersion } from './inventory.ts'

import type { TestContext } from 'node:test'

// Use the real interpreter, host, IPC and bridge without installing Pi or contacting a provider.
export const fixture = Buffer.from(`
  import { realpathSync } from 'node:fs'
  const home = process.cwd()
  if (realpathSync(process.env.HOME) !== realpathSync(home)) process.exit(1)
  process.once('message', ({ origin, model, tools, protocol, ticket: early, prompt: text }) => {
    if (early || text) process.exit(1)
    const api = protocol === 'openai-chat' ? 'openai-completions' : protocol === 'openai-responses' ? 'openai-responses' : 'anthropic-messages'
    const provider = protocol === 'openai-responses' ? 'openai' : 'mexerica-engine'
    const settings = { provider, baseUrl: origin, model, api, tools: tools.map(t => t.name) }
    if (model === 'altered') settings.tools.push('extra')
    if (model === 'substitute') settings.model = 'other'
    if (model === 'redirect') settings.baseUrl = 'https://example.invalid'
    if (model === 'provider') settings.provider = 'other'
    process.send({ kind: 'settings', settings })
    process.once('message', async ({ prompt, history = [], ticket }) => {
      if (!ticket) process.exit(1)
      if (protocol === 'openai-responses' && prompt === 'Check page') {
        const user = { role: 'user', content: [{ type: 'input_text', text: prompt }] }
        const context = history.map(text => typeof text === 'string'
          ? { role: 'user', content: [{ type: 'input_text', text }] } : text)
        const post = (route, body) => fetch(origin + route, {
          method: 'POST',
          headers: { authorization: 'Bearer ' + ticket, 'content-type': 'application/json' },
          body: JSON.stringify({ model, ...body }),
        })
        const measure = await post('/responses/input_tokens', { input: [user], truncation: 'disabled' })
        if (!measure.ok) return process.send({ kind: 'error' })
        const call = (input) => post('/responses', {
          store: false, input: [...context, ...input],
          context_management: [{ type: 'compaction', compact_threshold: 1000 }],
        })
        const response = await call([user])
        if (!response.ok) return process.send({ kind: 'error' })
        let result = await response.json()
        if (result.continue) {
          const next = await call([user, { type: 'function_call_output', call_id: 'call_1', output: 'done' }])
          if (!next.ok) return process.send({ kind: 'error' })
          result = await next.json()
        }
        process.send({ kind: 'modelCallUsage', call: {
          id: 'fixture-call', modelId: model, dispatchedAt: 123, route: 'openai-responses',
          outcome: 'completed', inputTokens: 4, outputTokens: 3, totalTokens: 7,
        } })
        return process.send({
          kind: 'done', history: result.history ?? [...history, prompt], tokens: 7,
          operations: [{ inputTokens: 4, outputTokens: 3, totalTokens: 7 }],
        })
      }
      process.send({ kind: 'text', text: JSON.stringify(history) })
      if (prompt === 'stall') {
        process.on('message', () => {})
        return
      }
      process.send({ kind: 'text', text: prompt })
      process.send({ kind: 'done', history: [...history, prompt], tokens: 7, operations: [] })
    })
  })
  process.send({ kind: 'ready', executable: process.execPath, home, version: '${engineVersion}' })
`)

mock.module('./inventory.ts', {
  namedExports: {
    enginePackage: { ...enginePackage, sha256: createHash('sha256').update(fixture).digest('hex') },
    engineProvider,
    engineVersion,
  },
})
const { EngineHost } = await import('./host.ts')
const { engineProfile, scopeOf } = await import('./profile.ts')

export const config = {
  protocol: 'openai-chat' as const,
  model: 'demo',
  baseUrl: 'https://example.invalid',
}

export function setup(
  t: TestContext,
  options: Partial<ConstructorParameters<typeof EngineHost>[0]> = {},
) {
  const root = mkdtempSync(path.join(tmpdir(), 'engine-'))
  const identity = { owner: 'owner', device: 'device', server: 'https://example.invalid' }
  const store = new Map<string, string>()
  const keys = {
    get: (k: string) => Promise.resolve(store.get(k) ?? null),
    set: (k: string, v: string) => {
      store.set(k, v)

      return Promise.resolve()
    },
    delete: (k: string) => Promise.resolve(store.delete(k)),
  }
  const file = path.join(root, enginePackage.file)

  writeFileSync(file, fixture)
  const host = new EngineHost({ ...options, root, keys, identity: () => identity, file })
  const ref = host.create()
  const id = ref.instanceId
  const profile = engineProfile(root, scopeOf(identity), id)

  t.after(() => {
    host.close()
    rmSync(root, { recursive: true, force: true })
  })

  return { root, store, file, host, identity, ref, id, profile, keys }
}
