import { lstatSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { parse, stringify } from 'yaml'

import { hermesOpenRouter, namesHermesProvider } from '../local-runtime/providers.ts'

const CONFIG = path.join('.hermes', 'config.yaml')

/** The `model` settings that are whole without anything else from the terminal. */
const PORTABLE = new Set([
  'provider',
  'default',
  'model',
  'name',
  'base_url',
  'api_base',
  'api_mode',
  'context_length',
  'ollama_num_ctx',
])

type Settings = Record<string, unknown>

const isSettings = (value: unknown): value is Settings =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** A Hermes config and its text: empty when there is no file, undefined when it cannot be used. */
function readConfig(home: string): { text?: string; settings: Settings } | undefined {
  const file = path.join(home, CONFIG)
  const stat = lstatSync(file, { throwIfNoEntry: false })

  if (!stat) return { settings: {} }
  if (!stat.isFile() || stat.size > 262_144) return
  const text = readFileSync(file, 'utf8')
  const settings: unknown = parse(text) ?? {}

  return isSettings(settings) ? { text, settings } : undefined
}

/** Whether an endpoint is a plain web address, with no user, password, query or fragment in it. */
function plainUrl(value: unknown): boolean {
  const url = URL.parse(String(value))

  return Boolean(
    url &&
    /^https?:$/u.test(url.protocol) &&
    !url.username &&
    !url.password &&
    !url.search &&
    !url.hash,
  )
}

/** The terminal's `model` section, when it names a provider and needs nothing else from there. */
function terminalModel(owner: string): Settings | undefined {
  const model = readConfig(owner)?.settings.model

  if (!isSettings(model) || !namesHermesProvider(stringify({ model }))) return
  const whole = Object.entries(model).every(
    ([key, value]) => !value || (PORTABLE.has(key) && typeof value !== 'object'),
  )

  return whole && [model.base_url, model.api_base].filter(Boolean).every(plainUrl)
    ? model
    : undefined
}

/**
 * What the terminal's Hermes login needs beside it: Hermes keeps the chosen provider in its config
 * and runs no turn without one. `next` is the config to write, absent when the agent's home already
 * names a provider or the login needs none. Undefined when the login would not work here.
 */
export function hermesModel(
  owner: string,
  home: string,
  auth: string,
): { previous?: string; next?: string } | undefined {
  const own = readConfig(home)

  if (!own) return
  if (own.text !== undefined && namesHermesProvider(own.text)) return {}
  const model = terminalModel(owner)

  if (!model) return hermesOpenRouter(auth) ? {} : undefined

  return { previous: own.text, next: stringify({ ...own.settings, model }) }
}

/** Writes the agent's Hermes config, or takes it away when there was none. */
export function writeHermesConfig(home: string, text: string | undefined): void {
  const file = path.join(home, CONFIG)

  if (text === undefined) return rmSync(file, { force: true })
  writeFileSync(`${file}.tmp`, text, { mode: 0o600 })
  renameSync(`${file}.tmp`, file)
}
