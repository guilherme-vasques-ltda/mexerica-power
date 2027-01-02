// Mexerica: IA do Mexerica for OpenCode and Pi. The backend hands each turn a token
// of its own (MEXERICA_AI_TOKEN, which OpenAB rewrites in the session's credentials folder every
// turn and renewal) and the route names it offers (MEXERICA_AI_MODELS, in the session env).
// The agent reads its provider key once, at start, so it gets a key for a loopback relay instead;
// the relay reads the turn's current token on every request and sends it to the backend. The
// token never enters the agent's config or environment.
import { randomBytes, timingSafeEqual } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { Readable } from 'node:stream'

import { MODEL_SETTINGS, readJson, writeJson } from '../pi-session.mjs'
import { agentFileReader } from './own-folder.mjs'

export const MEXERICA_AI_PROVIDER_ID = 'mexerica-ai'
const PROVIDER_NAME = 'IA do Mexerica'
const TOKEN_FILE = 'MEXERICA_AI_TOKEN'
const MODEL_ID = /^[\w.:@-]{1,100}$/u
const MAX_BODY = 16 * 1024 * 1024
const ROUTES = new Map([
  ['GET /v1/models', '/mexerica-ai/v1/models'],
  ['POST /v1/chat/completions', '/mexerica-ai/v1/chat/completions'],
])
const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1'])

/** The route names the backend offered, each a name the app could show. */
export function mexericaAiModels(value) {
  return [
    ...new Set(
      String(value ?? '')
        .split(',')
        .map((name) => name.trim())
        .filter((name) => MODEL_ID.test(name)),
    ),
  ]
}

function backendOrigin(value) {
  try {
    const url = new URL(String(value ?? '').trim())
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return undefined
    if (url.username || url.password || url.search || url.hash) return undefined
    return url.href.replace(/\/+$/, '')
  } catch {
    return undefined
  }
}

const sameKey = (given, key) => {
  const a = Buffer.from(given)
  const b = Buffer.from(key)
  return a.length === b.length && timingSafeEqual(a, b)
}

function reply(res, status, code, message) {
  res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' })
  res.end(JSON.stringify({ error: { message, type: 'mexerica_ai_error', code } }))
}

async function readBody(req) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > MAX_BODY) return null
    chunks.push(chunk)
  }
  return Buffer.concat(chunks)
}

function turnToken(dir) {
  try {
    return readFileSync(join(dir, TOKEN_FILE), 'utf8').trim() || null
  } catch {
    return null
  }
}

/**
 * The relay's address, key, models and close; undefined when the runtime does not ask for it
 * (MEXERICA_AI_RELAY), the backend offers nothing, or the session has no backend or credentials
 * folder.
 */
async function startRelay(env, fetchImpl) {
  const models = mexericaAiModels(env.MEXERICA_AI_MODELS)
  const backend = backendOrigin(env.NUPHOS_BACKEND_URL)
  const dir = env.OPENAB_CREDENTIALS_DIR
  if (env.MEXERICA_AI_RELAY !== '1' || models.length === 0 || !backend || !dir) return undefined
  const key = randomBytes(24).toString('hex')
  const requests = new Set()

  const server = createServer(async (req, res) => {
    const target = ROUTES.get(`${req.method} ${(req.url ?? '').split('?')[0]}`)
    if (
      !LOOPBACK.has(req.socket.remoteAddress ?? '') ||
      !sameKey(req.headers.authorization ?? '', `Bearer ${key}`)
    )
      return reply(res, 401, 'unauthorized', 'Unknown caller')
    if (!target) return reply(res, 404, 'not_found', 'Not found')
    const token = turnToken(dir)
    if (!token) return reply(res, 401, 'turn_required', 'IA do Mexerica answers only an agent turn')
    let body
    try {
      body = req.method === 'POST' ? await readBody(req) : undefined
    } catch {
      return res.destroy()
    }
    if (body === null) return reply(res, 413, 'payload_too_large', 'Request body is too large')
    const abort = new AbortController()
    requests.add(abort)
    res.once('close', () => {
      abort.abort()
      requests.delete(abort)
    })
    try {
      const upstream = await fetchImpl(`${backend}${target}`, {
        method: req.method,
        headers: {
          authorization: `Bearer ${token}`,
          ...(body ? { 'content-type': 'application/json' } : {}),
        },
        body,
        redirect: 'error',
        signal: abort.signal,
      })
      res.writeHead(upstream.status, {
        'content-type': upstream.headers.get('content-type') ?? 'application/json',
        'cache-control': 'no-store',
      })
      if (!upstream.body) return res.end()
      Readable.fromWeb(upstream.body)
        .on('error', () => res.destroy())
        .pipe(res)
    } catch {
      if (!res.headersSent)
        reply(res, 502, 'mexerica_ai_unavailable', 'IA do Mexerica is unavailable')
      else res.destroy()
    }
  })

  try {
    await new Promise((resolve, reject) => {
      server.once('error', reject)
      server.listen(0, '127.0.0.1', resolve)
    })
  } catch {
    return undefined
  }

  return {
    baseURL: `http://127.0.0.1:${server.address().port}/v1`,
    key,
    models,
    close: () => {
      for (const abort of requests) abort.abort()
      server.close()
      server.closeAllConnections()
    },
  }
}

/**
 * OpenCode's env with the IA do Mexerica provider, and the relay's close; the model a Bot starts
 * on is the session's own, else the first route offered, never OpenCode's free third-party one.
 */
export async function openCodeMexericaAi(env, fetchImpl = fetch) {
  let config
  try {
    config = JSON.parse(env.OPENCODE_CONFIG_CONTENT || '{}')
  } catch {
    return { env, close: () => undefined }
  }
  const relay = await startRelay(env, fetchImpl)
  if (!relay) return { env, close: () => undefined }
  const { baseURL, key, models, close } = relay

  return {
    env: {
      ...env,
      OPENCODE_CONFIG_CONTENT: JSON.stringify({
        ...config,
        model:
          typeof config.model === 'string' && config.model
            ? config.model
            : `${MEXERICA_AI_PROVIDER_ID}/${models[0]}`,
        provider: {
          ...config.provider,
          [MEXERICA_AI_PROVIDER_ID]: {
            npm: '@ai-sdk/openai-compatible',
            name: PROVIDER_NAME,
            options: { baseURL, apiKey: key },
            models: Object.fromEntries(models.map((id) => [id, { name: id }])),
          },
        },
      }),
    },
    close,
  }
}

/**
 * The IA do Mexerica provider in the models of the conversation's own Pi directory, and the
 * relay's close. Pi starts on its first route while no model was chosen at sign-in.
 */
export async function piMexericaAi(env, fetchImpl = fetch) {
  const relay = await startRelay(env, fetchImpl)
  if (!relay) return undefined
  const { baseURL, key, models, close } = relay
  // Pi leaves an image out of a request to a model not said to take one.
  const images = new Set(mexericaAiModels(env.MEXERICA_AI_IMAGE_MODELS))
  const modelsFile = join(env.PI_CODING_AGENT_DIR, 'models.json')
  const settingsFile = join(env.PI_CODING_AGENT_DIR, 'settings.json')
  const read = agentFileReader(env)
  const saved = readJson(modelsFile, read)
  const settings = readJson(settingsFile, read)
  const [provider, model] = MODEL_SETTINGS

  writeJson(modelsFile, {
    ...saved,
    providers: {
      ...saved.providers,
      [MEXERICA_AI_PROVIDER_ID]: {
        name: PROVIDER_NAME,
        baseUrl: baseURL,
        api: 'openai-completions',
        apiKey: key,
        models: models.map((id) => ({
          id,
          name: id,
          ...(images.has(id) ? { input: ['text', 'image'] } : {}),
        })),
      },
    },
  })
  if (!settings[model])
    writeJson(settingsFile, {
      ...settings,
      [provider]: MEXERICA_AI_PROVIDER_ID,
      [model]: models[0],
    })
  return { close }
}
