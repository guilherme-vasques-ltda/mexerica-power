// Reads the AI key and address the person's own terminal already uses (MEP-1735): Claude Code's
// settings and variables, Codex's config.toml, and Pi's files and variables. Nothing is copied to
// disk: it is read again at each start, so a key changed or removed in the terminal follows.
import { readFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { parse } from 'smol-toml'

import { LOOPBACK_PROVIDER_HOSTS } from '../../main/mexerica/compatible-connection.ts'

import { PI_PROVIDERS } from './pi-providers.ts'

import type { TerminalKeyAgent } from '../../../shared/mexerica/terminal-key.ts'

type Env = NodeJS.ProcessEnv
type Json = Record<string, unknown>

/** One address the relay may reach, and what it adds to each request there. */
export type Upstream = {
  base: string
  key: string
  headers?: Record<string, string>
  query?: Record<string, string>
}

export type TerminalLogin = {
  /** By the name the agent's own address carries on the relay. */
  upstreams: Record<string, Upstream>
  /** The terminal's model choices, never a secret. */
  env?: Record<string, string>
  model?: string
  pi?: { providers: Record<string, Json>; settings: Json }
}

const record = (value: unknown): Json =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Json) : {}
const text = (value: unknown) => (typeof value === 'string' && value.trim() ? value.trim() : '')

function readJson(file: string): Json {
  try {
    return record(JSON.parse(readFileSync(file, 'utf8')))
  } catch {
    return {}
  }
}

const homeOf = (env: Env) => env.HOME ?? env.USERPROFILE ?? os.homedir()

/** The address when a key may be sent there: https, or http to this computer. */
function safeBase(value: string): string | undefined {
  const url = URL.parse(value)

  if (!url || url.username || url.password || url.search || url.hash) return
  const local = url.protocol === 'http:' && LOOPBACK_PROVIDER_HOSTS.has(url.hostname)

  return url.protocol === 'https:' || local ? url.href.replace(/(?<!\/)\/+$/u, '') : undefined
}

/** A key as one header value can carry it. */
const safeKey = (value: unknown) => {
  const key = text(value)

  return /^[\x21-\x7e]+$/u.test(key) ? key : ''
}

function headersOf(value: unknown): Record<string, string> {
  return Object.fromEntries(
    Object.entries(record(value)).flatMap(([name, header]) =>
      typeof header === 'string' && /^[\w-]+$/u.test(name) && /^[\x20-\x7e]*$/u.test(header)
        ? [[name.toLowerCase(), header]]
        : [],
    ),
  )
}

const CLAUDE_MODELS = [
  'ANTHROPIC_MODEL',
  'ANTHROPIC_DEFAULT_OPUS_MODEL',
  'ANTHROPIC_DEFAULT_SONNET_MODEL',
  'ANTHROPIC_DEFAULT_HAIKU_MODEL',
]
const CLAUDE_PIECES = 'CLAUDE_CODE_ENABLE_FINE_GRAINED_TOOL_STREAMING'
const CLAUDE_CLOUDS = [
  'CLAUDE_CODE_USE_BEDROCK',
  'CLAUDE_CODE_USE_VERTEX',
  'CLAUDE_CODE_USE_FOUNDRY',
]

function claudeLogin(env: Env): TerminalLogin | undefined {
  const dir = env.CLAUDE_CONFIG_DIR ?? path.join(homeOf(env), '.claude')
  // Claude Code lets its settings win over the shell.
  const set = { ...env, ...record(readJson(path.join(dir, 'settings.json')).env) }

  if (CLAUDE_CLOUDS.some((name) => text(set[name]))) return
  const token = safeKey(set.ANTHROPIC_AUTH_TOKEN)
  const key = token || safeKey(set.ANTHROPIC_API_KEY)
  const base = safeBase(text(set.ANTHROPIC_BASE_URL) || 'https://api.anthropic.com')

  if (!key || !base) return
  const custom = text(set.ANTHROPIC_CUSTOM_HEADERS)
    .split('\n')
    .map((line) => [
      line.slice(0, line.indexOf(':')).trim(),
      line.slice(line.indexOf(':') + 1).trim(),
    ])

  // The relay hides from Claude Code that this is Anthropic's own API, which sends a reply piece
  // by piece when asked; any other address keeps Claude Code's default.
  const direct = URL.parse(base)?.host === 'api.anthropic.com'

  return {
    upstreams: {
      claude: {
        base,
        key,
        headers: {
          ...headersOf(Object.fromEntries(custom)),
          ...(token ? { authorization: `Bearer ${token}` } : { 'x-api-key': key }),
        },
      },
    },
    env: {
      ...(direct ? { [CLAUDE_PIECES]: '1' } : {}),
      ...Object.fromEntries(
        [...CLAUDE_MODELS, CLAUDE_PIECES].flatMap((name) =>
          text(set[name]) ? [[name, text(set[name])]] : [],
        ),
      ),
    },
  }
}

const OPENAI = 'https://api.openai.com/v1'

function codexLogin(env: Env): TerminalLogin | undefined {
  const file = path.join(env.CODEX_HOME ?? path.join(homeOf(env), '.codex'), 'config.toml')
  let config: Json = {}

  try {
    config = record(parse(readFileSync(file, 'utf8')))
  } catch {
    // No config, or not TOML: the variables alone say which key to use.
  }
  const id = text(config.model_provider)
  const provider = record(record(config.model_providers)[id])
  const model = text(config.model)

  if (id && id !== 'openai') {
    // Another provider was chosen there: its own key, never OpenAI's sent somewhere else.
    const base = safeBase(text(provider.base_url))
    const key = safeKey(env[text(provider.env_key)]) || safeKey(provider.experimental_bearer_token)

    if (!base || !key || (provider.wire_api && provider.wire_api !== 'responses')) return
    const fromEnv = Object.entries(record(provider.env_http_headers)).map(([name, variable]) => [
      name,
      env[text(variable)],
    ])

    return {
      upstreams: {
        codex: {
          base,
          key,
          headers: {
            ...headersOf(provider.http_headers),
            ...headersOf(Object.fromEntries(fromEnv)),
          },
          query: Object.fromEntries(
            Object.entries(record(provider.query_params)).map(([name, value]) => [
              name,
              String(value),
            ]),
          ),
        },
      },
      ...(model ? { model } : {}),
    }
  }
  const key = safeKey(env.OPENAI_API_KEY)
  const base = safeBase(text(config.openai_base_url) || text(env.OPENAI_BASE_URL) || OPENAI)

  return key && base
    ? { upstreams: { codex: { base, key } }, ...(model ? { model } : {}) }
    : undefined
}

/** Pi's own forms of a value: literal or "$NAME". A "!command" is never run here. */
function piValue(value: unknown, env: Env): string {
  const raw = text(value)

  if (raw.startsWith('!')) return ''
  const name = /^\$\{?([A-Za-z_]\w*)\}?$/u.exec(raw)?.[1]

  if (name) return text(env[name])

  return /(^|[^$])\$[A-Za-z_{]/u.test(raw) ? '' : raw.replaceAll('$$', () => '$')
}

function piLogin(env: Env): TerminalLogin | undefined {
  const dir = env.PI_CODING_AGENT_DIR ?? path.join(homeOf(env), '.pi', 'agent')
  const saved = readJson(path.join(dir, 'auth.json'))
  const own = record(readJson(path.join(dir, 'models.json')).providers)
  const settings = readJson(path.join(dir, 'settings.json'))
  const upstreams: Record<string, Upstream> = {}
  const providers: Record<string, Json> = {}

  for (const id of new Set([...Object.keys(PI_PROVIDERS), ...Object.keys(own)])) {
    if (!/^[\w.-]{1,80}$/u.test(id)) continue
    const known = PI_PROVIDERS[id]
    const custom = record(own[id])
    const entry = record(saved[id])
    const key = safeKey(
      (entry.type === 'api_key' && piValue(entry.key, env)) ||
        piValue(custom.apiKey, env) ||
        known?.env.map((name) => text(env[name])).find(Boolean),
    )
    const base = safeBase(text(custom.baseUrl) || known?.base || '')

    if (!key || !base) continue
    const headers = Object.fromEntries(
      Object.entries(record(custom.headers)).map(([name, value]) => [name, piValue(value, env)]),
    )
    const {
      apiKey: _key,
      headers: _headers,
      baseUrl: _base,
      models,
      modelOverrides,
      ...rest
    } = custom

    upstreams[id] = { base, key, headers: headersOf(headers) }
    providers[id] = {
      ...rest,
      // A model with an address or headers of its own would go around the relay.
      ...(Array.isArray(models)
        ? { models: models.filter((model) => !record(model).baseUrl && !record(model).headers) }
        : {}),
      ...(modelOverrides
        ? {
            modelOverrides: Object.fromEntries(
              Object.entries(record(modelOverrides)).map(([model, override]) => {
                const { headers: _own, baseUrl: _address, ...kept } = record(override)

                return [model, kept]
              }),
            ),
          }
        : {}),
    }
  }
  if (!Object.keys(upstreams).length) return
  const chosen = text(settings.defaultProvider)

  return {
    upstreams,
    pi: {
      providers,
      settings: upstreams[chosen]
        ? {
            defaultProvider: chosen,
            ...(text(settings.defaultModel) ? { defaultModel: text(settings.defaultModel) } : {}),
          }
        : {},
    },
  }
}

const FIND: Record<TerminalKeyAgent, (env: Env) => TerminalLogin | undefined> = {
  'claude-code': claudeLogin,
  codex: codexLogin,
  pi: piLogin,
}

/** The terminal's key for this agent, or undefined when it has none this app can use. */
export function terminalLogin(agent: TerminalKeyAgent, env: Env): TerminalLogin | undefined {
  return FIND[agent](env)
}

export const hostsOf = (login: TerminalLogin) => [
  ...new Set(Object.values(login.upstreams).map(({ base }) => new URL(base).host)),
]
