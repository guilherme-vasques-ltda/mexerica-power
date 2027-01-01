// Mexerica: what a subagent of OpenCode asks reaches the conversation, and the answer reaches it.
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { test } from 'node:test'

import { openCodeSubagents, subagentTitle } from '../image/mexerica/opencode-subagents.mjs'

const until = async (check) => {
  for (let i = 0; i < 200 && !check(); i++) await new Promise((resolve) => setTimeout(resolve, 10))
  assert.ok(check(), 'timed out')
}

/** A stand-in for OpenCode 1.x's server: `child` works for `middle`, which works for `root`. */
async function openCode(t) {
  const parents = { child: 'middle', middle: 'root' }
  const replies = []
  const streams = new Set()
  const server = createServer((request, response) => {
    const { pathname } = new URL(request.url, 'http://localhost')
    if (request.headers.authorization !== `Basic ${btoa('opencode:secret')}`)
      return response.writeHead(401).end()
    const json = (value) => response.end(JSON.stringify(value))
    if (pathname === '/event') {
      response.writeHead(200, { 'content-type': 'text/event-stream' })
      response.write('data: {"type":"server.connected"}\n\n')
      streams.add(response)
      return response.on('close', () => streams.delete(response))
    }
    const reply = /^\/permission\/(.+)\/reply$/u.exec(pathname)
    if (reply) {
      let body = ''
      request.on('data', (chunk) => (body += chunk))
      return request.on('end', () => {
        replies.push([reply[1], JSON.parse(body).reply])
        json(true)
      })
    }
    if (pathname === '/session/child/message/m1')
      return json({ parts: [{ callID: 'c1', state: { input: { name: 'x' } } }] })
    const session = /^\/session\/(\w+)$/u.exec(pathname)
    if (session) return json({ id: session[1], parentID: parents[session[1]] })
    response.writeHead(404).end()
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => {
    server.closeAllConnections()
    server.close()
  })
  const send = (type, properties) => {
    for (const stream of streams) stream.write(`data: ${JSON.stringify({ type, properties })}\n\n`)
  }
  return { endpoint: { port: server.address().port, password: 'secret' }, replies, streams, send }
}

const request = (id, sessionID = 'child') => ({
  id,
  sessionID,
  permission: 'team_delete',
  metadata: {},
  tool: { messageID: 'm1', callID: 'c1' },
})

async function following(t) {
  const server = await openCode(t)
  const sent = []
  const heard = []
  const working = new Set(['root'])
  const subagents = openCodeSubagents({
    write: (message) => sent.push(message),
    log: () => {},
    isOpen: (sessionId) => sessionId === 'root',
    isWorking: (sessionId) => working.has(sessionId),
    active: (sessionId, report) => heard.push([sessionId, Boolean(report)]),
  })
  t.after(() => subagents.stop())
  subagents.follow(server.endpoint, '/work', 'root')
  await until(() => server.streams.size === 1)
  return { ...server, subagents, sent, heard, working }
}

const answer = (id, optionId) => ({ id, result: { outcome: { outcome: 'selected', optionId } } })

test('a request of a nested subagent is asked in the conversation with its input, and answered', async (t) => {
  const { subagents, sent, send, replies } = await following(t)
  send('permission.asked', request('p1'))
  await until(() => sent.length === 1)
  const [{ id, method, params }] = sent

  assert.equal(method, 'session/request_permission')
  assert.equal(params.sessionId, 'root')
  assert.equal(params.toolCall.title, 'team_delete')
  assert.equal(params.toolCall.name, 'team_delete')
  assert.deepEqual(params.toolCall.rawInput, { name: 'x' })
  assert.equal(subagents.answered(answer('another', 'once')), false)
  assert.equal(subagents.answered(answer(id, 'once')), true)
  await until(() => replies.length === 1)

  send('permission.asked', request('p2'))
  await until(() => sent.length === 2)
  subagents.answered({ id: sent[1].id, result: { outcome: { outcome: 'cancelled' } } })
  await until(() => replies.length === 2)
  assert.deepEqual(replies, [
    ['p1', 'once'],
    ['p2', 'reject'],
  ])
})

test("the conversation's own requests are left to OpenCode, and one nobody can answer is refused", async (t) => {
  const { sent, send, replies } = await following(t)
  send('permission.asked', request('own', 'root'))
  send('permission.asked', request('lost', 'unknown'))
  await until(() => replies.length === 1)

  assert.deepEqual(replies, [['lost', 'reject']])
  assert.deepEqual(sent, [])
})

test('a turn that ends refuses what its subagents still ask', async (t) => {
  const { subagents, sent, send, replies, working } = await following(t)
  send('permission.asked', request('p1'))
  await until(() => sent.length === 1)
  working.clear()
  subagents.ended('root')
  await until(() => replies.length === 1)
  assert.equal(subagents.answered(answer(sent[0].id, 'once')), false)
  send('permission.asked', request('late'))
  await until(() => replies.length === 2)

  assert.deepEqual(replies, [
    ['p1', 'reject'],
    ['late', 'reject'],
  ])
  assert.equal(sent.length, 1)
})

test('a working subagent keeps its turn active, and a lost stream is followed again', async (t) => {
  const { heard, send, streams } = await following(t)
  send('message.part.delta', { sessionID: 'child' })
  send('message.part.delta', { sessionID: 'child' })
  send('message.part.delta', { sessionID: 'root' })
  await until(() => heard.length === 1)
  assert.deepEqual(heard, [['root', true]])
  for (const stream of streams) stream.destroy()
  await until(() => streams.size === 0)
  await until(() => streams.size === 1)
})

test('what a 2.x subagent asks keeps its session active until it is answered, with or without a turn', async () => {
  const states = []
  const working = new Set()
  const subagents = openCodeSubagents({
    isWorking: (sessionId) => working.has(sessionId),
    state: (...said) => states.push(said),
  })
  const ask = (id, meta = { 'opencode/child-session': { title: 'Helper' } }) =>
    subagents.asked({ id, params: { sessionId: 'root', toolCall: { _meta: meta } } })
  const settled = () => new Promise((resolve) => setImmediate(resolve))

  ask(0, {})
  assert.deepEqual([states, subagents.busy('root')], [[], false], 'the turn’s own request')
  ask(1)
  ask(2)
  assert.equal(subagents.answered(answer(1, 'once')), false, 'OpenCode takes the answer itself')
  await settled()
  assert.deepEqual(states, [
    ['root', 'active'],
    ['root', 'active'],
  ])
  subagents.answered(answer(2, 'reject'))
  await settled()
  assert.deepEqual(states.at(-1), ['root', 'idle'])

  // Asked while the turn runs, it outlives the turn.
  states.length = 0
  working.add('root')
  ask(3)
  working.delete('root')
  assert.equal(subagents.busy('root'), true)
  subagents.answered(answer(3, 'once'))
  await settled()
  assert.deepEqual(states, [['root', 'idle']])
})

test('a reply a 2.x agent begins once its subagent is done is active until it is quiet', async () => {
  const states = []
  const working = new Set(['root'])
  const subagents = openCodeSubagents({
    isWorking: (sessionId) => working.has(sessionId),
    state: (...said) => states.push(said.join(' ')),
    quietMs: 40,
  })
  const sent = (update, opens = true) => subagents.sent({ sessionId: 'root', update }, opens)
  const quiet = () => new Promise((resolve) => setTimeout(resolve, 90))

  working.clear()
  sent({ content: 'late' })
  assert.deepEqual(states, [], 'no subagent worked for this session')
  working.add('root')
  sent({ toolCallId: 'call', name: 'subagent', status: 'pending' })
  working.clear()
  sent({ toolCallId: 'child:1', _meta: { 'opencode/child-session': { title: 'Helper' } } })
  sent({ used: 1 }, false)
  assert.deepEqual(states, [])

  sent({ content: 'It is done.' })
  sent({ toolCallId: 't', status: 'pending' })
  await quiet()
  assert.deepEqual(states, ['root active'], 'a tool still runs')
  sent({ toolCallId: 't', status: 'completed' }, false)
  await quiet()
  assert.deepEqual(states, ['root active', 'root idle'])

  // The person's next turn takes over and ends on its own.
  sent({ content: 'more' })
  working.add('root')
  subagents.follow(undefined, undefined, 'root')
  await quiet()
  assert.deepEqual(states, ['root active', 'root idle', 'root active'])
  assert.equal(subagents.busy('root'), false)
})

test('a 2.x subagent’s call is titled as the call, not as the model named the subagent', () => {
  const call = (title, name) => ({
    params: {
      toolCall: { title, name, _meta: { 'opencode/child-session': { title: 'nice one' } } },
    },
  })
  const titled = (message) => subagentTitle(message).params.toolCall.title

  assert.equal(titled(call('nice one', 'team_delete')), 'team_delete')
  assert.equal(titled(call('nice one: /a.txt', 'write')), '/a.txt')
  assert.equal(titled(call('team_delete', 'team_delete')), 'team_delete')
  assert.equal(subagentTitle({ params: { update: { title: 'x' } } }).params.update.title, 'x')
})
