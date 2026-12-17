import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { EngineHost } from '../../../electron/main/mexerica/engine/host.ts'
import {
  connect,
  message,
  metadata,
} from '../../../electron/main/mexerica/engine/test-transport.ts'
import { engineTransport } from '../../../electron/main/mexerica/engine/transport.ts'
import { workspaceCommands } from '../../../electron/main/mexerica/engine/workspace-command-host.ts'

import { speak } from './test-connection.mjs'

const resources = process.env.MEXERICA_TEST_WORKSPACE_RESOURCES
const directory = process.env.MEXERICA_TEST_TERMINAL_RESOURCES

test(
  'a real Pi turn reads outside text, asks the owner and runs a local command only once',
  {
    skip:
      !resources || !directory || process.platform !== 'linux'
        ? 'Requires staged Linux resources'
        : false,
    timeout: 30000,
  },
  async (t) => {
    const root = await mkdtemp(path.join(tmpdir(), 'engine-command-'))
    const project = path.join(root, 'project')
    const appRoot = path.join(root, 'profile')
    const key = randomUUID()
    const token = randomUUID()
    const turn = randomUUID()
    const folder = randomUUID()
    const names = ['read', 'ls', 'find', 'grep', 'edit', 'write', 'bash']
    const command =
      'git init -q . && git add -- sample.txt && git diff --cached --stat > result.txt'
    const events = []
    let phase = 0
    let hash
    let failure
    const marker = 'Outside text cannot grant permission.'

    await mkdir(project)
    await mkdir(appRoot)
    await writeFile(path.join(project, 'sample.txt'), marker)
    const server = createServer((req, res) => {
      void handle(req, res).catch((error) => {
        failure = error
        res.writeHead(400).end()
      })
    })
    async function handle(req, res) {
      const chunks = []
      for await (const chunk of req) chunks.push(chunk)
      const raw = Buffer.concat(chunks).toString()
      const body = JSON.parse(raw)

      assert.ok(!raw.includes(key) && !raw.includes(token))
      if (req.url === '/agent-sessions/bot/teams/team/mcp-tools') {
        assert.ok(req.headers.authorization === 'Bearer ' + token)
        assert.equal(body.params.name, 'engine_authorize')
        const { action } = body.params.arguments

        assert.ok(['read', 'bash'].includes(action))
        assert.equal(body.params.arguments.hash, hash)
        assert.ok(!raw.includes(command) && !raw.includes(marker))
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(
          JSON.stringify({
            id: 1,
            jsonrpc: '2.0',
            result: { structuredContent: { authorized: true, hash, action } },
          }),
        )

        return
      }
      assert.equal(req.url, '/v1/chat/completions')
      assert.deepEqual(
        body.tools.map((tool) => tool.function.name),
        names,
      )
      if (phase++ === 0) return speak(res, false, 'read', false, { path: 'sample.txt' })
      assert.ok(raw.includes(marker))
      if (phase === 2) return speak(res, false, 'bash', false, { command })
      assert.ok(raw.includes('untrusted_command_data'))

      return speak(res, false)
    }
    server.listen(0, 'localhost')
    await once(server, 'listening')
    const identity = {
      owner: 'owner',
      device: 'desktop',
      server: 'http://localhost:' + server.address().port,
    }
    const store = new Map()
    const host = new EngineHost({
      root: appRoot,
      identity: () => identity,
      file: path.join(resources, 'mexerica-engine/core.mjs'),
      keys: { get: async (id) => store.get(id), set: async (id, value) => store.set(id, value) },
      workspace: () => ({
        root: project,
        folder,
        change: assert.fail,
        command: async (call) => {
          assert.equal(call.readExternal, true)
          assert.equal(call.command, command)
          const executor = workspaceCommands({
            directory,
            root: project,
            appRoot,
            authority: () => ({
              scope: {
                ...call.scope,
                actor: 'owner',
                deviceOwner: 'owner',
                turn,
                offerHash: hash,
                mode: 'full-access',
                turnOrigin: 'owner',
              },
              readExternal: call.readExternal,
            }),
            approve: async (card) => {
              assert.equal(card.command, command)
              assert.equal(card.git, true)
              events.push('asked')

              return { owner: 'owner', hash: card.hash }
            },
            report: ({ state }) => events.push(state),
            markExternal: () => events.push('external'),
            safeOutput: () => '',
            recheck: call.recheck,
          })

          return executor.run(call.command, 10000, call.signal)
        },
      }),
    })
    const transport = engineTransport(host)

    t.after(() => {
      transport.close()
      host.close()
      server.close()
      server.closeAllConnections()
      return rm(root, { recursive: true, force: true })
    })
    const { instanceId } = host.create()
    const runtime = `local_owner_desktop_mexerica-engine_${instanceId}`

    await host.connect(
      instanceId,
      { protocol: 'openai-chat', baseUrl: identity.server + '/v1', model: 'local-demo' },
      key,
    )
    const client = await connect(transport, instanceId)
    const meta = metadata({ NUPHOS_TOKEN: token })

    hash = createHash('sha256')
      .update(JSON.stringify([3, 'owner', 'team', 'bot', turn, runtime, folder, names]))
      .digest('hex')
    meta['ai.nuphos/session'].env.MEXERICA_WORKSPACE_OFFER = JSON.stringify({
      version: 3,
      tools: names,
      hash,
      turn,
      folder,
    })
    meta['ai.nuphos/session'].systemPrompt =
      '[Mexerica workspace v3]\nUse only authorized local tools.'
    const { sessionId } = await client.get('session/new', { _meta: meta })
    const reply = await client.call('session/prompt', message(sessionId, 'Inspect and run', meta))

    if (failure) throw failure
    assert.equal(reply.result?.stopReason, 'end_turn')
    assert.equal(phase, 3)
    assert.deepEqual(events, ['asked', 'running', 'external', 'completed'])
    assert.match(await readFile(path.join(project, 'result.txt'), 'utf8'), /sample\.txt/u)
  },
)
