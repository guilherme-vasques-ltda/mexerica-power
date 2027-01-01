// Keep proxy selection local to this upload. Changing NODE_USE_ENV_PROXY would
// also affect the agent and every command it starts.
import http from 'node:http'
import https from 'node:https'
import { nuphosProxyEnv } from '../mcp-bridge-config.mjs'

export async function uploadFetch(url, options) {
  const { protocol, hostname } = new URL(url)
  const proxyEnv = nuphosProxyEnv(process.env)
  const key = protocol === 'https:' ? 'HTTPS_PROXY' : 'HTTP_PROXY'
  if (!proxyEnv[key] && !proxyEnv[key.toLowerCase()]) return fetch(url, options)

  const local =
    ['localhost', 'localhost.', '[::1]'].includes(hostname) || /^127(\.\d+){3}$/.test(hostname)
  const transport = protocol === 'https:' ? https : http
  const agent = new transport.Agent({ proxyEnv: local ? {} : proxyEnv })
  const { body, signal, ...rest } = options
  signal.throwIfAborted()
  let abort
  try {
    return await new Promise((resolve, reject) => {
      // A pending CONNECT may not emit an error until the proxy responds.
      abort = () => reject(signal.reason)
      signal.addEventListener('abort', abort, { once: true })
      const request = transport.request(
        url,
        { ...rest, agent, signal, timeout: 10_000 },
        (response) => {
          const chunks = []
          let size = 0
          response.on('error', reject)
          response.on('data', (chunk) => {
            // Only creation and finalization return metadata we need.
            if (rest.method === 'PUT') return
            size += chunk.length
            if (size > 1024 * 1024) response.destroy(new Error('Upload response too large'))
            else chunks.push(chunk)
          })
          response.on('end', () =>
            resolve({
              ok: response.statusCode >= 200 && response.statusCode < 300,
              json: async () => JSON.parse(Buffer.concat(chunks).toString('utf8')),
              text: async () => Buffer.concat(chunks).toString('utf8'),
            }),
          )
        },
      )
      request.on('timeout', () => request.destroy(new Error('Upload timed out')))
      request.on('error', reject)
      request.end(body)
    })
  } finally {
    signal.removeEventListener('abort', abort)
    agent.destroy()
  }
}
