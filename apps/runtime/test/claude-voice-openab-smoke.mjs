import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

test(
  'the built gateway forwards the voice profile to a fresh Claude Code session',
  {
    skip: !process.env.MEXERICA_ACP_AGENT,
    timeout: 30_000,
  },
  async (t) => {
    const requests = []
    const root = mkdtempSync(join(tmpdir(), 'voice-gateway-smoke-'))
    t.after(() => rmSync(root, { recursive: true, force: true }))
    const model = createServer(async (req, res) => {
      const body = await Array.fromAsync(req)
      if (req.url?.split('?')[0] !== '/v1/messages') {
        res.writeHead(404).end()
        return
      }
      requests.push(JSON.parse(Buffer.concat(body).toString('utf8')))
      res.writeHead(200, { 'content-type': 'text/event-stream' })
      const event = (type, data) =>
        res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`)
      event('message_start', {
        message: {
          id: 'msg_fixture',
          type: 'message',
          role: 'assistant',
          model: 'claude-stub',
          content: [],
          stop_reason: null,
          stop_sequence: null,
          usage: { input_tokens: 1, output_tokens: 1 },
        },
      })
      event('content_block_start', { index: 0, content_block: { type: 'text', text: '' } })
      event('content_block_delta', { index: 0, delta: { type: 'text_delta', text: 'ready' } })
      event('content_block_stop', { index: 0 })
      event('message_delta', { delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 1 } })
      event('message_stop', {})
      res.end()
    })
    await new Promise((resolve) => model.listen(0, '127.0.0.1', resolve))
    t.after(() => model.close())
    const config = join(root, 'config.toml')
    writeFileSync(
      config,
      `${readFileSync('/etc/openab/config.toml', 'utf8')}
ANTHROPIC_BASE_URL = "http://127.0.0.1:${model.address().port}"
ANTHROPIC_API_KEY = "sk-ant-fixture-only"
CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC = "1"
`,
    )
    const fixture = 'fixture-only-not-a-secret-000000000000'
    const gateway = spawn('openab', ['run', '-c', config], {
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, OPENAB_RUNTIME_CONSOLE: 'false', OPENAB_ACP_AUTH_KEY: fixture },
    })
    t.after(() => gateway.kill())
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Gateway did not start')), 5000)
      const started = (chunk) => {
        if (!chunk.toString().includes('unified webhook server listening')) return
        clearTimeout(timer)
        resolve()
      }
      gateway.stdout.on('data', started)
      gateway.stderr.on('data', started)
      gateway.once('error', (error) => {
        clearTimeout(timer)
        reject(error)
      })
    })
    const socket = new WebSocket('ws://127.0.0.1:8080/acp', [`openab.bearer.${fixture}`, 'acp.v1'])
    t.after(() => socket.close())
    await new Promise((resolve, reject) => {
      socket.addEventListener('open', resolve, { once: true })
      socket.addEventListener('error', reject, { once: true })
    })
    let next = 0
    const ask = (method, params) =>
      new Promise((resolve, reject) => {
        const id = ++next
        const timer = setTimeout(() => reject(new Error(`${method} timed out`)), 10_000)
        const receive = ({ data }) => {
          const frame = JSON.parse(data)
          if (frame.id !== id) return
          socket.removeEventListener('message', receive)
          clearTimeout(timer)
          if (frame.error) reject(new Error(`${method}: ${frame.error.message}`))
          else resolve(frame.result)
        }
        socket.addEventListener('message', receive)
        socket.send(JSON.stringify({ jsonrpc: '2.0', id, method, params }))
      })
    const init = await ask('initialize', { protocolVersion: 1, clientCapabilities: {} })
    const caps = init.agentCapabilities
    assert.equal(caps.mcpCapabilities.http, true)
    assert.equal(caps._meta['dev.openab/sessionAuthority'], 2)
    assert.equal(caps._meta['dev.openab/permissionRelay'], true)
    assert.ok(caps._meta['dev.openab/adapterVersion'].split('+').includes('mexerica-voice-turn.1'))
    const { sessionId } = await ask('session/new', {
      cwd: '/workspace',
      mcpServers: [],
      _meta: {
        'dev.openab/permissionPolicy': 'relay',
        'ai.nuphos/runtimeAuthority': 2,
        claudeCode: { options: { env: { MEXERICA_VOICE_TURN: '1' } } },
      },
    })
    const sentinel = 'VOICE-CONTRACT-CURRENT-TURN'
    await ask('session/prompt', { sessionId, prompt: [{ type: 'text', text: sentinel }] })
    const delivered = requests.find(
      (request) => JSON.stringify(request.messages).includes(sentinel) && request.tools?.length,
    )
    assert.ok(delivered, 'the synthetic request must reach Claude Code through OpenAB')
    assert.deepEqual(delivered.tools.map(({ name }) => name).sort(), [
      'Edit',
      'Glob',
      'Grep',
      'Read',
      'Write',
    ])
    // The adapter already tore down the query. The published CI base is older than
    // the gateway source and may not yet offer session/close.
    await ask('session/close', { sessionId }).catch((error) => {
      if (!error.message.startsWith('session/close: Method not found')) throw error
    })
  },
)
