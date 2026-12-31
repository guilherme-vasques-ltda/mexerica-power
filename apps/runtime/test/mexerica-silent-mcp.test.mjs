// Mexerica: an OpenCode session opens without the MCP servers that never answer.
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { test } from 'node:test'

import { silentMcpNotice, silentMcpServers } from '../image/mexerica/silent-mcp.mjs'

async function server(t, answer) {
  const asked = []
  const listening = createServer((request, response) => {
    let body = ''
    request.on('data', (chunk) => (body += chunk))
    request.on('end', () => {
      asked.push([request.headers.authorization, JSON.parse(body).method])
      answer?.(response)
    })
  })
  await new Promise((resolve) => listening.listen(0, '127.0.0.1', resolve))
  t.after(() => {
    listening.closeAllConnections()
    listening.close()
  })
  return { url: `http://127.0.0.1:${listening.address().port}/mcp`, asked }
}

test('only a server that says nothing is silent, and all are asked at once', async (t) => {
  const quiet = await server(t)
  const alsoQuiet = await server(t)
  const stream = await server(t, (response) => {
    response.writeHead(200, { 'content-type': 'text/event-stream' })
    response.write(': open\n\n')
  })
  const refuses = await server(t, (response) => response.writeHead(401).end())
  const moved = await server(t, (response) =>
    response.writeHead(302, { location: 'http://127.0.0.1:1/' }).end(),
  )
  const headers = [{ name: 'Authorization', value: 'Bearer x' }]
  const servers = [
    { name: 'quiet', type: 'http', url: quiet.url, headers },
    { name: 'stream', url: stream.url },
    { name: 'also quiet', url: alsoQuiet.url },
    { name: 'refuses', url: refuses.url },
    { name: 'moved', url: moved.url },
    { name: 'gone', url: 'http://127.0.0.1:1/mcp' },
    { name: 'broken', url: 'not an address' },
    { name: 'program', command: 'node', args: [], env: [] },
  ]
  const started = Date.now()
  const silent = await silentMcpServers(servers, 300, { HTTP_PROXY: 'http://127.0.0.1:1' })

  assert.deepEqual(
    silent.map(({ name }) => name),
    ['quiet', 'also quiet'],
  )
  assert.ok(Date.now() - started < 3000)
  assert.deepEqual(quiet.asked, [['Bearer x', 'initialize']])
})

test('the Agent is told which servers were left out', () => {
  assert.equal(silentMcpNotice([]), '')
  assert.equal(
    silentMcpNotice([{ name: 'crm' }]),
    '## Custom MCP servers\n\n- crm was not added: it did not answer when the conversation opened.',
  )
})
