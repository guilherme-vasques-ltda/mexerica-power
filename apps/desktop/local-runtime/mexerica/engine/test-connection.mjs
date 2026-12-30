import assert from 'node:assert/strict'
import { ChildProcess } from 'node:child_process'
import { randomBytes, randomUUID } from 'node:crypto'
import { readFileSync, readdirSync, realpathSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

import { writeInstances } from '../../../electron/main/local-runtime/agent-instances.ts'
import { userDir } from '../../../electron/main/local-runtime/controller-types.ts'
import { saveCustomProvider } from '../../../electron/main/local-runtime/custom-provider.ts'
import { engineCards, readEngineCardLinks } from '../../../electron/main/mexerica/engine/card.ts'
import { managedTurn } from '../../../electron/main/mexerica/engine/grant.ts'
import { engineManaged } from '../../../electron/main/mexerica/engine/managed.ts'

export function watchProcess(t, root) {
  const values = []
  const fresh = () => {
    const value = randomBytes(25).toString('hex')
    values.push(value)
    return value
  }
  const clean = (data) => !values.some((value) => data.includes(value))
  let safe = true
  const inspect = (data) => {
    if (!clean(JSON.stringify(data))) safe = false
  }
  for (const method of ['warn', 'error', 'log', 'info'])
    t.mock.method(console, method, (...args) => inspect(args))
  const spawn = ChildProcess.prototype.spawn
  const launches = t.mock.method(ChildProcess.prototype, 'spawn', function (options) {
    inspect(options)
    assert.equal(realpathSync(options.file), realpathSync(process.execPath))
    assert.ok(options.cwd.endsWith(path.sep + 'home'))
    assert.ok(options.cwd.startsWith(realpathSync(root) + path.sep))
    const result = spawn.call(this, options)
    const send = this.send
    this.send = function (message, ...rest) {
      inspect(message)
      return send.call(this, message, ...rest)
    }
    this.on('message', inspect)
    return result
  })
  return {
    clean,
    fresh,
    verify() {
      assert.ok(launches.mock.callCount() > 0)
      for (const entry of readdirSync(root, { recursive: true, withFileTypes: true })) {
        if (!entry.isFile()) continue
        assert.ok(clean(readFileSync(path.join(entry.parentPath, entry.name), 'utf8')))
      }
      assert.ok(safe)
    },
  }
}

export function connections(root, identity, keys, watch, kind, card = 'other') {
  const { owner } = identity
  const instanceId = randomUUID()
  const account = userDir(root, owner)
  const dir = userDir(path.join(root, 'instances', instanceId), owner)
  const session = watch.fresh()
  let key = watch.fresh()
  let permission
  const managed = kind === 'managed'
  const linkCard = (enabled) => {
    const links = enabled ? [{ instanceId, runtimeId: 'external', card }] : []
    writeFileSync(path.join(account, 'mexerica-connect-ai.json'), JSON.stringify(links))
  }
  const issueGrant = (id) => {
    const value = watch.fresh()
    if (managed) key = value
    return managedTurn(identity, id, 'demo', {
      'dev.openab/credentials': { MEXERICA_AI_TOKEN: value, NUPHOS_TOKEN: watch.fresh() },
    })
  }
  return {
    options: {
      cards: engineCards(root, keys, (id) => readEngineCardLinks(root, id)),
      managed: engineManaged(() => ({ userId: owner, api: identity.server, token: session })),
    },
    managed,
    session,
    linkCard,
    issueGrant,
    key: () => key,
    grant(id) {
      if (!managed) return undefined
      permission = issueGrant(id)
      return permission
    },
    refresh() {
      if (!managed) return
      const previous = key
      key = watch.fresh()
      assert.ok(permission.refresh({ MEXERICA_AI_TOKEN: previous }, { MEXERICA_AI_TOKEN: key }))
    },
    async connect(host, id, config) {
      key = watch.fresh()
      if (managed) return host.connectManaged(id, config.model)
      if (kind === 'direct') return host.connect(id, config, key)
      writeInstances(account, [
        { instanceId, provider: 'opencode', label: 'Existing', state: 'ready' },
      ])
      linkCard(true)
      await saveCustomProvider(keys, dir, 'opencode', {
        type: config.protocol,
        name: 'Local',
        baseUrl: config.baseUrl,
        models: config.models ?? [config.model],
        apiKey: key,
      })
      return host.connectCard(id, instanceId, config.model)
    },
  }
}

export const speak = async (res, anth, tool, wait, args, { stop, lateBlock } = {}) => {
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' })
  const send = (type, obj) =>
    res.write('event: ' + type + '\ndata: ' + JSON.stringify({ type, ...obj }) + '\n\n')
  const chat = (delta, reason = null) =>
    res.write(
      'data: ' +
        JSON.stringify({
          id: 'chatcmpl-demo',
          model: 'local-demo',
          created: 1,
          object: 'chat.completion.chunk',
          choices: [{ index: 0, delta, finish_reason: reason }],
          ...(reason && { usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 } }),
        }) +
        '\n\n',
    )
  const block = (d) => send('content_block_delta', { index: 0, delta: d })
  if (anth) {
    send('message_start', {
      message: {
        id: 'msg_demo',
        type: 'message',
        role: 'assistant',
        content: [],
        model: 'local-demo',
        stop_reason: null,
        stop_sequence: null,
        usage: { input_tokens: 10, output_tokens: 1 },
      },
    })
    send('content_block_start', {
      index: 0,
      content_block: tool
        ? { type: 'tool_use', id: 'toolu_demo', name: tool, input: {} }
        : { type: 'text', text: '' },
    })
  } else chat({ role: 'assistant' })
  if (tool) {
    if (anth) {
      for (const part of typeof args === 'string'
        ? [args]
        : args
          ? [JSON.stringify(args)]
          : ['{"fil', 'ter":"shar', 'ed"}'])
        block({ type: 'input_json_delta', partial_json: part })
    } else
      chat({
        tool_calls: [
          {
            index: 0,
            id: 'call_demo',
            type: 'function',
            function: { name: tool, arguments: JSON.stringify(args ?? {}) },
          },
        ],
      })
  } else {
    const text = (v) => (anth ? block({ type: 'text_delta', text: v }) : chat({ content: v }))
    text('alpha')
    await delay(wait ? 850 : 35)
    text('beta')
  }
  if (anth) {
    if (stop === null) {
      res.end()
      return
    }
    if (!lateBlock) send('content_block_stop', { index: 0 })
    send('message_delta', {
      delta: { stop_reason: stop ?? (tool ? 'tool_use' : 'end_turn'), stop_sequence: null },
      usage: { output_tokens: 5 },
    })
    if (lateBlock) send('content_block_stop', { index: 0 })
    send('message_stop', {})
  } else {
    chat({}, tool ? 'tool_calls' : 'stop')
    res.write('data: [DONE]\n\n')
  }
  res.end()
}
