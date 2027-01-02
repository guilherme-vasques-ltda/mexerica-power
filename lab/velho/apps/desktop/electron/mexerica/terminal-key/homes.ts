// How each agent's own home points at the relay (MEP-1735). The files name variables, never a key:
// the relay's address, and the names of the relay key and of the session's folder.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import {
  applyCodexProvider,
  CODEX_KEY_ENV,
} from '../../main/local-runtime/custom-provider-codex.ts'

import { TURN_HEADER } from './relay.ts'

import type { TerminalKeyAgent } from '../../../shared/mexerica/terminal-key.ts'
import type { TerminalLogin } from './find.ts'

/** The relay key's variable, which also tells the adapters the terminal's key is in use. */
export const RELAY_KEY_ENV = 'MEXERICA_TERMINAL_KEY'
/** Set by each adapter for its own session (local-runtime/terminal-key-turn.mjs). */
export const TURN_ENV = 'MEXERICA_TERMINAL_TURN'

type Json = Record<string, unknown>

const record = (value: unknown): Json =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Json) : {}

function readJson(file: string): Json {
  try {
    return record(JSON.parse(readFileSync(file, 'utf8')))
  } catch {
    return {}
  }
}

const writeJson = (file: string, value: Json) =>
  writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 })

const PI_KEY = `$${RELAY_KEY_ENV}`

/** Pi's own models.json and settings.json without what an earlier start wrote for the relay. */
function clearPi(dir: string) {
  const file = path.join(dir, 'models.json')
  const models = readJson(file)
  const providers = record(models.providers)
  const ours = Object.keys(providers).filter((id) => record(providers[id]).apiKey === PI_KEY)

  if (!ours.length) return
  for (const id of ours) Reflect.deleteProperty(providers, id)
  writeJson(file, { ...models, providers })
  const { defaultProvider, defaultModel, ...settings } = readJson(path.join(dir, 'settings.json'))

  if (typeof defaultProvider === 'string' && ours.includes(defaultProvider))
    writeJson(path.join(dir, 'settings.json'), settings)
}

function applyPi(home: string, url: string, login: TerminalLogin) {
  const dir = path.join(home, '.pi', 'agent')
  const models = readJson(path.join(dir, 'models.json'))
  const ours = Object.fromEntries(
    Object.entries(login.pi?.providers ?? {}).map(([id, provider]) => [
      id,
      {
        ...provider,
        baseUrl: `${url}/${id}`,
        apiKey: PI_KEY,
        headers: { [TURN_HEADER]: `$${TURN_ENV}` },
      },
    ]),
  )

  mkdirSync(dir, { recursive: true, mode: 0o700 })
  writeJson(path.join(dir, 'models.json'), {
    ...models,
    providers: { ...record(models.providers), ...ours },
  })
  writeJson(path.join(dir, 'settings.json'), {
    ...readJson(path.join(dir, 'settings.json')),
    ...login.pi?.settings,
  })
}

/** Points the agent's own home at the relay. Claude Code needs no file, only variables. */
export function applyRelay(
  agent: TerminalKeyAgent,
  home: string,
  url: string,
  login: TerminalLogin,
): void {
  if (agent === 'codex')
    applyCodexProvider(
      path.join(home, 'config.toml'),
      { baseUrl: `${url}/codex`, models: login.model ? [login.model] : [] },
      { [TURN_HEADER]: TURN_ENV },
    )
  if (agent === 'pi') {
    clearPi(path.join(home, '.pi', 'agent'))
    applyPi(home, url, login)
  }
}

/** Takes the relay out of a home that no longer uses it; Codex's goes as its home is prepared. */
export function clearRelay(agent: TerminalKeyAgent, home: string): void {
  if (agent === 'pi' && existsSync(home)) clearPi(path.join(home, '.pi', 'agent'))
}

/** What the agent's process gets: the relay's address and key, and the terminal's model choices. */
export function relayEnv(
  agent: TerminalKeyAgent,
  url: string,
  key: string,
  login: TerminalLogin,
): Record<string, string> {
  return {
    [RELAY_KEY_ENV]: key,
    ...(agent === 'claude-code'
      ? { ...login.env, ANTHROPIC_BASE_URL: `${url}/claude`, ANTHROPIC_AUTH_TOKEN: key }
      : {}),
    ...(agent === 'codex' ? { [CODEX_KEY_ENV]: key } : {}),
  }
}
