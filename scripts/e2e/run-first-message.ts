// Mexerica: node --experimental-strip-types scripts/e2e/run-first-message.ts [pi,opencode,claude-code,codex].
// What each agent CLI sends its model on the first and second message, kept whole in the artifacts.
// Everything is the real one except the model, which answers from this computer and costs nothing.
import { mkdirSync, symlinkSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

import { client, must } from './binding-access-scenarios.ts'
import { firstMessageModel } from './first-message-model.ts'
import { GATEWAY_URL } from './mexerica-ai-steps.ts'
import { artifacts, until } from './processes.ts'
import { agentOn, grantMexericaAi, pass, prove, requests, RUNTIME_DIR } from './run-pi-common.ts'
import { startSecondComputer } from './second-computer.ts'
import { startStack } from './stack.ts'

import type { Json } from './run-pi-common.ts'

const wanted = (process.argv[2] ?? 'pi,opencode,claude-code,codex').split(',')
const out = join(artifacts, 'first-message')

await prove(async () => {
  const { root, asked } = await firstMessageModel()

  mkdirSync(out, { recursive: true })
  const stack = await startStack({
    backendStub: {
      preload: resolve(import.meta.dirname, 'mexerica-ai-stub.ts'),
      env: {
        MEXERICA_AI_GATEWAY: 'true',
        MEXERICA_AI_GATEWAY_URL: GATEWAY_URL,
        MEXERICA_AI_GATEWAY_TOKEN: 'e2e-gateway-token',
        MEXERICA_AI_GATEWAY_ROUTES: 'mexerica-e2e=openrouter/e2e',
        MEXERICA_AI_GATEWAY_ESTIMATE_USD_PER_MTOK: '0:0',
        MEXERICA_E2E_AI_LOG: join(artifacts, 'mexerica-ai.jsonl'),
      },
    },
  })
  const as = client(stack.apiUrl, stack.token)

  grantMexericaAi(stack, stack.email)
  const first = ((await as('GET', '/teams/' + stack.teamId + '/agent-runtimes')).body as Json)
    .runtimes as Json[]
  const userId = String(first.find((r) => r.local?.ownerUserId)?.local.ownerUserId)

  console.log('user', userId)
  const computer = await startSecondComputer(stack, 'E2E computer', {
    runtimeDir: RUNTIME_DIR,
    env: {
      ANTHROPIC_API_KEY: 'e2e',
      ANTHROPIC_BASE_URL: root + '/claude',
      OPENAI_API_KEY: 'e2e',
      OPENAI_BASE_URL: root + '/openai/v1',
    },
    prepare: (home, agentHome) => {
      const bin = join(home, '.local', 'bin')
      const own = join(agentHome, 'users', userId, 'opencode-home')
      const config = join(own, '.config', 'opencode')
      const share = join(own, '.local', 'share', 'opencode')

      for (const dir of [bin, config, share]) mkdirSync(dir, { recursive: true })
      for (const name of ['claude', 'codex', 'opencode'])
        symlinkSync('/usr/bin/' + name, join(bin, name))
      writeFileSync(
        join(config, 'opencode.json'),
        JSON.stringify({
          model: 'e2e/e2e',
          provider: {
            e2e: {
              npm: '@ai-sdk/openai-compatible',
              name: 'e2e',
              options: { baseURL: root + '/chat/v1', apiKey: 'e2e' },
              models: { e2e: { name: 'e2e', limit: { context: 400000, output: 8000 } } },
            },
          },
        }),
      )
      writeFileSync(join(share, 'auth.json'), JSON.stringify({ e2e: { type: 'api', key: 'e2e' } }))
    },
  })
  const added = await as('POST', '/teams/' + stack.teamId + '/mcp-servers', {
    name: 'orders',
    url: root + '/mcp',
  })

  must(added.status === 201, 'the connector to be added, got ' + added.text)
  const connector = {
    credentialAccess: { mcpServerIds: [String((added.body as Json).mcpServer.id)] },
  }
  const listed = async () =>
    ((await as('GET', '/teams/' + stack.teamId + '/agent-runtimes')).body as Json)
      .runtimes as Json[]
  const on = async (provider: string) =>
    (await listed()).find(
      (r) => r.provider === provider && String(r.id).includes(computer.deviceId) && r.local?.online,
    )
  const projectMade = await as('POST', '/teams/' + stack.teamId + '/mexerica-projects', {
    name: 'Loja',
    instructions: 'Responda em portugues. Os pedidos ficam na pasta pedidos.',
  })

  console.log('project', projectMade.status, projectMade.text.slice(0, 300))
  for (const provider of wanted) {
    try {
      await until(provider + ' to be online', () => on(provider), 90_000)
    } catch {
      console.log(
        'SKIP',
        provider,
        JSON.stringify((await listed()).map((r) => [r.provider, r.local?.online, r.status])),
      )
      continue
    }
    const runtime = (await on(provider))!

    for (const kind of ['comum', 'berga', 'projeto', 'conectores']) {
      try {
        let id: string | undefined

        if (kind === 'berga') {
          const made = await as('POST', '/teams/' + stack.teamId + '/berga/chat', {})

          console.log('berga', made.status, made.text.slice(0, 200))
          id = String((made.body as Json).sessionId ?? (made.body as Json).conversation?.sessionId)
          const pinned = await as(
            'POST',
            '/agent/conversations/' + id + '/runtime?teamId=' + stack.teamId,
            { teamId: stack.teamId, runtimeId: runtime.id },
          )

          console.log('berga runtime', pinned.status, pinned.text.slice(0, 200))
        }
        const agent = await agentOn(stack, runtime.id, { title: kind + ' ' + provider, id })

        if (kind === 'projeto') {
          const project = (projectMade.body as Json).project ?? projectMade.body
          const linked = await as(
            'PUT',
            '/teams/' + stack.teamId + '/mexerica-projects/bots/' + agent.sessionId,
            { projectId: project.id },
          )

          console.log('linked', linked.status, linked.text.slice(0, 200))
        }
        for (const turn of [1, 2]) {
          const marker = 'MARK-' + provider + '-' + kind + '-' + String(turn)
          const mine = () =>
            [...asked.map((a) => a.body), ...requests()].filter((b) =>
              JSON.stringify(b.messages ?? b.input ?? '').includes(marker),
            )

          await agent.send('Oi ' + marker, [], kind === 'conectores' ? connector : {})
          await until(marker, async () => mine().length > 0, 120_000)
          await agent.idle(120_000)
          mine().forEach((body, i) =>
            writeFileSync(
              join(out, [provider, kind, turn, i].join('_') + '.json'),
              JSON.stringify(body),
            ),
          )
        }
        pass(provider + ' ' + kind)
      } catch (error) {
        console.log('FAIL', provider, kind, String(error).slice(0, 500))
      }
    }
  }
})
