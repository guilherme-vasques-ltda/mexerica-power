// OpenCode can retry a free-tier refusal inside an open prompt without another ACP update.
// Its loopback status endpoint gives the session-specific retry reason without parsing logs.
import { randomBytes } from 'node:crypto'
import { createServer } from 'node:net'

export function openCodeStatusRefusal(status, sessionId) {
  const entry = status?.[sessionId]

  if (entry?.type !== 'retry') return undefined
  if (
    entry.action?.reason !== 'free_tier_limit' &&
    !/^free usage limit reached\b/i.test(entry.message ?? '')
  )
    return undefined
  return typeof entry.message === 'string' && entry.message.trim() ? entry.message : undefined
}

/** Choose a loopback port and a fresh password for one OpenCode process. */
export async function openCodeEndpoint() {
  const server = createServer()
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  const port = server.address().port
  await new Promise((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve())),
  )
  return { port, password: randomBytes(24).toString('hex') }
}

/** An unavailable or malformed endpoint is not a reason to end a turn. */
export async function openCodeRefusal(endpoint, sessionId, directory) {
  try {
    const query = directory ? `?directory=${encodeURIComponent(directory)}` : ''
    const response = await fetch(`http://127.0.0.1:${endpoint.port}/session/status${query}`, {
      headers: {
        Authorization: `Basic ${Buffer.from(`opencode:${endpoint.password}`).toString('base64')}`,
      },
      signal: AbortSignal.timeout(1500),
    })
    if (!response.ok) return undefined
    return openCodeStatusRefusal(await response.json(), sessionId)
  } catch {
    return undefined
  }
}

export async function openCodeCompatibleSession(bridge, env) {
  const { origin, control, protocol, name, models } = JSON.parse(bridge)
  const url = new URL(origin)
  if (url.hostname !== '127.0.0.1' || url.protocol !== 'http:' || url.origin !== origin) {
    throw new Error('Invalid compatible provider bridge.')
  }
  const lease = new AbortController()
  const timer = setTimeout(() => lease.abort(), 5000)
  try {
    const response = await fetch(`${origin}/session`, {
      method: 'POST',
      headers: { authorization: `Bearer ${control}` },
      signal: lease.signal,
      redirect: 'error',
    })
    if (response.status !== 201 || !response.body) throw new Error()
    const reader = response.body.getReader()
    let line = ''
    while (!line.includes('\n')) {
      const { done, value } = await reader.read()
      if (done || line.length > 512) throw new Error()
      line += Buffer.from(value).toString()
    }
    const { token } = JSON.parse(line.split('\n')[0])
    if (typeof token !== 'string' || !/^[\w-]{43}$/u.test(token)) throw new Error()
    const config = JSON.parse(env.OPENCODE_CONFIG_CONTENT || '{}')
    const id = 'nuphos-custom'

    return {
      env: {
        ...env,
        OPENCODE_CONFIG_CONTENT: JSON.stringify({
          ...config,
          provider: {
            ...config.provider,
            [id]: {
              npm:
                protocol === 'anthropic-messages'
                  ? '@ai-sdk/anthropic'
                  : '@ai-sdk/openai-compatible',
              name,
              options: { baseURL: origin, apiKey: token },
              models: Object.fromEntries(models.map((model) => [model, { name: model }])),
            },
          },
          model: config.model ?? `${id}/${models[0]}`,
        }),
      },
      close: () => {
        lease.abort()
        void reader.cancel().catch(() => {})
      },
    }
  } catch {
    lease.abort()
    throw new Error('Unable to open the compatible provider in this session.')
  } finally {
    clearTimeout(timer)
  }
}
