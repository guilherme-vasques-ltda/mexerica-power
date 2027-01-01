// OpenCode connects the MCP servers of a session before it opens the session: 2.x one at a time,
// about 30 s for each that never answers, and 1.x about 60 s however many there are. So they are
// all asked first, at once, and the session opens without the silent ones. One that answered can
// still fail when OpenCode connects it, which OpenCode says only in its status or its log.
import http from 'node:http'
import https from 'node:https'

import { nuphosProxyEnv } from '../mcp-bridge-config.mjs'
import { openCodeFetch } from '../opencode-session.mjs'

const HANDSHAKE = JSON.stringify({
  jsonrpc: '2.0',
  id: 1,
  method: 'initialize',
  params: {
    protocolVersion: '2025-06-18',
    capabilities: {},
    clientInfo: { name: 'mexerica', version: '1' },
  },
})

/** Whether the server sent nothing for `timeoutMs`. An error, a redirect or a refusal is an answer. */
function isSilent({ url, headers = [] }, timeoutMs, env) {
  return new Promise((resolve) => {
    const { protocol, hostname } = new URL(url)
    const transport = protocol === 'https:' ? https : http
    const local =
      hostname === 'localhost' || hostname === '[::1]' || /^127(\.\d+){3}$/u.test(hostname)
    const agent = new transport.Agent({ proxyEnv: local ? {} : nuphosProxyEnv(env) })
    const done = (silent) => {
      clearTimeout(timer)
      resolve(silent)
      request.destroy()
      agent.destroy()
    }
    const timer = setTimeout(done, timeoutMs, true)
    const request = transport.request(url, {
      method: 'POST',
      agent,
      headers: {
        ...Object.fromEntries(headers.map(({ name, value }) => [name, value])),
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
      },
    })
    request.on('response', () => done(false))
    request.on('error', () => done(false))
    request.end(HANDSHAKE)
  })
}

/** The HTTP servers among `servers` that never answered. */
export async function silentMcpServers(servers, timeoutMs, env = process.env) {
  const silent = await Promise.all(
    servers.map((server) => server.url && isSilent(server, timeoutMs, env).catch(() => false)),
  )
  return servers.filter((_, index) => silent[index])
}

/** The servers OpenCode 1.x opened without, after asking it once to connect them again. */
export async function openCodeLostMcp(endpoint, servers, directory) {
  // A busy computer, where a server is lost most easily, answers slowly too.
  const ask = (path, method) =>
    openCodeFetch(endpoint, path, directory, { method, signal: AbortSignal.timeout(20_000) })
  const lost = async () => {
    const response = await ask('/mcp', 'GET')
    if (!response.ok) throw new Error(`OpenCode answered ${response.status}`)
    const status = await response.json()
    return servers.filter(({ name }) => status[name]?.status !== 'connected')
  }
  let missing = []
  try {
    missing = await lost()
    if (!missing.length) return missing
    await Promise.allSettled(
      missing.map(({ name }) => ask(`/mcp/${encodeURIComponent(name)}/connect`, 'POST')),
    )
    return await lost()
  } catch {
    return missing
  }
}

/**
 * The server a line of OpenCode 2.x's log says it gave up on. 2.x has tried it again by then when
 * the connection dropped, and answers no one else's questions about it.
 */
export function openCode2LostMcp(line) {
  const [, quoted, plain] =
    /message="mcp connect failed" server=(?:("(?:[^"\\]|\\.)*")|(\S+))/u.exec(line) ?? []
  return quoted ? JSON.parse(quoted) : plain
}

/** What the Agent is told of them, worded as the server's own notices are. */
export function silentMcpNotice(servers) {
  if (!servers.length) return ''
  return [
    '## Custom MCP servers',
    '',
    ...servers.map(
      ({ name }) => `- ${name} was not added: it did not answer when the conversation opened.`,
    ),
  ].join('\n')
}
