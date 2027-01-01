// Mexerica: the OpenCode a bot runs reads no code from configuration a session can write. A folder
// or key in OpenCode's global configuration can make it run code: tools (tool/, tools/), plugins,
// local MCP servers, formatters and language servers. Each start gets a private configuration
// home instead: its opencode/ holds only the provider settings of the runtime's own global
// configuration (a region, a base URL, the chosen model), and every other entry links to the
// session's, so other programs keep their settings. The login stays shared (XDG_DATA_HOME/opencode).
//
// Its permission rules are not lost either: they are written into what each session starts with
// (mexerica/opencode-shell.mjs), where they can restrict and never allow more.
//
// OpenCode also reads ~/.opencode as configuration, and a session can write there: it does not
// start while that folder holds configuration, tools or plugins. Its bin/, where OpenCode's own
// installer puts the CLI, is left alone.
import {
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir, userInfo } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'

// The settings a provider and model choice need; nothing here starts a program.
const KEPT_KEYS = [
  '$schema',
  'provider',
  'model',
  'small_model',
  'enabled_providers',
  'disabled_providers',
]
// The order OpenCode merges its global files in.
const CONFIG_FILES = ['config.json', 'opencode.json', 'opencode.jsonc']
const CODE_ENTRIES = ['tool', 'tools', 'plugin', 'plugins', 'agent', 'agents', 'command', 'mode']

// A provider's package is loaded as code, plugins or not: only an AI SDK package by its bare name
// is kept (the scope belongs to the AI SDK, and the name carries no path, URL or version).
const AI_SDK_PACKAGE = /^@ai-sdk\/[a-z0-9-]+$/u

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)

/** JSON with comments and trailing commas, as OpenCode reads it; undefined when unreadable. */
export function parseJsonc(text) {
  let out = ''
  for (let i = 0; i < text.length; i++) {
    const char = text[i]
    if (char === '"') {
      let end = i + 1
      while (end < text.length && text[end] !== '"') end += text[end] === '\\' ? 2 : 1
      out += text.slice(i, end + 1)
      i = end
    } else if (char === '/' && text[i + 1] === '/') {
      while (i < text.length && text[i] !== '\n' && text[i] !== '\r') i++
      out += '\n'
    } else if (char === '/' && text[i + 1] === '*') {
      const end = text.indexOf('*/', i + 2)
      if (end < 0) return undefined
      i = end + 1
    } else out += char
  }
  try {
    return JSON.parse(out.replace(/,(\s*[}\]])/gu, '$1'))
  } catch {
    return undefined
  }
}

function merge(base, next) {
  const merged = { ...base }
  for (const [key, value] of Object.entries(next))
    merged[key] = isObject(value) && isObject(base[key]) ? merge(base[key], value) : value
  return merged
}

/** The provider settings of OpenCode's global configuration in `dir`; an unreadable file adds none. */
function withoutPackages(providers) {
  if (!isObject(providers)) return providers
  const kept = {}
  for (const [id, provider] of Object.entries(providers)) {
    if (!isObject(provider)) {
      kept[id] = provider
      continue
    }
    const { npm, models, ...rest } = provider
    const models_ = isObject(models)
      ? Object.fromEntries(
          Object.entries(models).map(([name, model]) => {
            if (!isObject(model) || !isObject(model.provider)) return [name, model]
            const { npm: modelNpm, ...modelProvider } = model.provider
            return [
              name,
              {
                ...model,
                provider: AI_SDK_PACKAGE.test(modelNpm ?? '')
                  ? { ...modelProvider, npm: modelNpm }
                  : modelProvider,
              },
            ]
          }),
        )
      : models
    kept[id] = {
      ...rest,
      ...(AI_SDK_PACKAGE.test(npm ?? '') ? { npm } : {}),
      ...(models === undefined ? {} : { models: models_ }),
    }
  }
  return kept
}

export function openCodeProviderSettings(dir) {
  let settings = {}
  for (const name of CONFIG_FILES) {
    let text
    try {
      text = readFileSync(join(dir, name), 'utf8')
    } catch {
      continue
    }
    const config = parseJsonc(text)
    if (!isObject(config)) continue
    settings = merge(
      settings,
      Object.fromEntries(KEPT_KEYS.filter((key) => key in config).map((key) => [key, config[key]])),
    )
  }
  return 'provider' in settings
    ? { ...settings, provider: withoutPackages(settings.provider) }
    : settings
}

// OpenCode 1.x's older way to write a rule: `tools: { write: false }`.
const EDIT_TOOLS = ['write', 'edit', 'patch', 'multiedit']
const EFFECTS = ['allow', 'ask', 'deny']
// A value OpenCode would refuse denies: what the person meant by it is not known.
const effect = (value) => (EFFECTS.includes(value) ? value : 'deny')

/** The rules of one configuration level, in OpenCode's order: [tool pattern, rule] pairs. */
function levelRules({ tools, permission, permissions }) {
  const map = {}
  for (const [name, on] of Object.entries(isObject(tools) ? tools : {}))
    map[EDIT_TOOLS.includes(name) ? 'edit' : name] = on === false ? 'deny' : 'allow'
  const own = isObject(permission) ? permission : permission ? { '*': permission } : {}
  // A key keeps the place it first had.
  for (const [key, value] of Object.entries(own))
    map[key] = isObject(value)
      ? Object.fromEntries(Object.entries(value).map(([name, rule]) => [name, effect(rule)]))
      : effect(value)
  // OpenCode 2.x writes a list instead.
  const list = (Array.isArray(permissions) ? permissions : [])
    .filter((rule) => typeof rule?.action === 'string')
    .map((rule) => [rule.action, { [rule.resource ?? '*']: effect(rule.effect) }])
  return [...Object.entries(map), ...list]
}

const RULE_KEYS = ['tools', 'permission', 'permissions', 'agent', 'agents']

/**
 * The permission rules of OpenCode's global configuration in `dirs`, a later folder read after an
 * earlier one: `rules` for every agent and `agents` by name. A file that sets rules and cannot be
 * read throws: a denial in it would be lost.
 */
export function openCodeGlobalRules(dirs) {
  const rules = []
  const agents = {}
  for (const dir of dirs) {
    let config = {}
    for (const name of CONFIG_FILES) {
      let text
      try {
        text = readFileSync(join(dir, name), 'utf8')
      } catch (error) {
        if (['ENOENT', 'ENOTDIR'].includes(error.code)) continue
        throw new Error(`Could not read OpenCode's configuration file ${name}: ${error.code}.`)
      }
      const file = parseJsonc(text)
      if (!isObject(file)) {
        if (!/"?(?:permissions?|tools)"?\s*:/u.test(text)) continue
        throw new Error(
          `OpenCode's configuration file ${name} sets permissions but is not valid. Correct it and try again.`,
        )
      }
      const listed = [...(config.permissions ?? []), ...(file.permissions ?? [])]
      config = merge(
        config,
        Object.fromEntries(RULE_KEYS.filter((key) => key in file).map((key) => [key, file[key]])),
      )
      if (listed.length) config.permissions = listed
    }
    rules.push(...levelRules(config))
    for (const group of [config.agent, config.agents])
      for (const [name, agent] of Object.entries(isObject(group) ? group : {}))
        if (isObject(agent)) (agents[name] ??= []).push(...levelRules(agent))
  }
  return { rules, agents }
}

/** Throws when ~/.opencode holds OpenCode configuration, tools or plugins. */
export function assertNoHomeOpenCodeConfig(home) {
  const dir = join(home, '.opencode')
  let entries
  try {
    entries = readdirSync(dir)
  } catch {
    return
  }
  // A folder that ignores case (macOS, Windows) also reads Tool/ or OpenCode.json.
  const names = entries.map((name) => name.toLowerCase())
  if (names.some((name) => CODE_ENTRIES.includes(name) || CONFIG_FILES.includes(name)))
    throw new Error(
      "OpenCode cannot start for a Bot while ~/.opencode holds configuration, tools or plugins. Move them to OpenCode's configuration folder.",
    )
}

const entriesOf = (dir) => {
  try {
    return readdirSync(dir)
  } catch {
    return []
  }
}
// A folder that ignores case (macOS, Windows) also reads .opencode/Plugin or OpenCode.json.
const names = (dir) => entriesOf(dir).map((name) => name.toLowerCase())
const isProjectFile = (name) => CONFIG_FILES.includes(name) && name !== 'config.json'
const isPluginFolder = (name) => name === 'plugin' || name === 'plugins'

const above = (dir) => (dirname(dir) === dir ? [dir] : [dir, ...above(dirname(dir))])
const realPath = (dir) => {
  try {
    return realpathSync(dir)
  } catch (error) {
    // A folder that is not there yet still has the ones above it.
    if (error.code !== 'ENOENT' || dirname(dir) === dir) throw error
    return join(realPath(dirname(dir)), basename(dir))
  }
}
/** `cwd` and every folder above it. OpenCode reads those of the real one, which a link hides. */
const projectFolders = (cwd) => new Set([...above(resolve(cwd)), ...above(realPath(resolve(cwd)))])

// OpenCode fills {env:…} and {file:…} in before it reads the JSON, so a key can be written with them.
const FILLED_IN = /\{(?:env|file):/u
function namesPlugins(file) {
  let text
  try {
    text = readFileSync(file, 'utf8')
  } catch (error) {
    return !['ENOENT', 'ENOTDIR', 'EISDIR'].includes(error.code)
  }
  const config = parseJsonc(text)
  if (!isObject(config)) return text.trim() !== ''
  const { plugin } = config

  return (
    Object.keys(config).some((key) => FILLED_IN.test(key)) ||
    (plugin !== undefined && !(Array.isArray(plugin) && plugin.length === 0))
  )
}

// Not HOME, which is the Agent's own here. An account the system does not list has none.
function personHome() {
  try {
    const { homedir } = userInfo()

    return existsSync(homedir) ? homedir : undefined
  } catch {
    return undefined
  }
}

/**
 * Whether the project has OpenCode plugins of its own, in `cwd` or any folder above it up to the
 * person's home, whose plugins are their own. Settings that name none do not count.
 */
export function hasProjectOpenCodePlugins(cwd, home = personHome()) {
  for (const dir of projectFolders(cwd)) {
    if (home && [resolve(home), realpathSync(home)].includes(dir)) continue
    for (const folder of [dir, join(dir, '.opencode')])
      if (
        entriesOf(folder).some(
          (name) => isProjectFile(name.toLowerCase()) && namesPlugins(join(folder, name)),
        )
      )
        return true
    for (const name of entriesOf(join(dir, '.opencode')))
      if (
        isPluginFolder(name.toLowerCase()) &&
        names(join(dir, '.opencode', name)).some((file) => /\.[cm]?[jt]sx?$/u.test(file))
      )
        return true
  }
  return false
}

/** What the person reads when OpenCode 1.x is asked to open such a project. */
export const PROJECT_PLUGINS_NEED_V2 =
  'OpenCode 1 does not open this project in Mexerica, because the project has its own plugins. Move this computer to OpenCode 2 and send your message again, or choose another AI for the Agent.'

/**
 * Throws when the project holds OpenCode settings of its own, in `cwd` or any folder above it. They
 * can name programs, and nothing of the project runs while its plan waits for the person.
 */
export function assertNoProjectOpenCodeConfig(cwd) {
  for (const dir of projectFolders(cwd))
    if (
      names(dir).some(isProjectFile) ||
      names(join(dir, '.opencode')).some((name) => isProjectFile(name) || isPluginFolder(name))
    )
      throw new Error(
        'The plan did not start: this project has its own OpenCode settings or plugins, which can run before you approve.',
      )
}

function link(target, path) {
  if (statSync(target).isDirectory()) return symlinkSync(target, path, 'junction')
  if (process.platform === 'win32') return copyFileSync(target, path)
  symlinkSync(target, path)
}

const PREFIX = 'mexerica-opencode-config-'

const alive = (pid) => {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return error.code === 'EPERM'
  }
}

// A home outlives a runtime killed before its agent exits: those of processes gone are removed.
function removeStaleHomes(root) {
  let names = []
  try {
    names = readdirSync(root)
  } catch {
    return
  }
  for (const name of names) {
    const pid = Number(/^mexerica-opencode-config-(\d+)-/u.exec(name)?.[1])
    if (pid && !alive(pid)) rmSync(join(root, name), { recursive: true, force: true })
  }
}

// A conversation home made before this kept a link to the runtime's OpenCode configuration.
function removeSharedConfigLink(env) {
  const path = join(configHome(env), 'opencode')
  try {
    if (lstatSync(path).isSymbolicLink()) unlinkSync(path)
  } catch {
    // None, or not removable: OpenCode does not read it either way.
  }
}

// OpenCode 1.x installs its plugin package into each new configuration folder, which can hold up the
// whole process for over a minute. No plugin runs here, so the folder says it is already there.
function skipPluginInstall(dir) {
  mkdirSync(join(dir, 'node_modules'))
  writeFileSync(
    join(dir, 'package-lock.json'),
    JSON.stringify({ packages: { '': { dependencies: { '@opencode-ai/plugin': '*' } } } }),
  )
}

export const configHome = (env) => env.XDG_CONFIG_HOME || join(env.HOME ?? '', '.config')

/**
 * The env OpenCode starts with, under a private configuration home, and how to remove it. The
 * provider settings come from `runtimeEnv`'s configuration, the other entries from `env`'s.
 */
export function openCodeConfigHome(env, runtimeEnv = env) {
  if (env.HOME) assertNoHomeOpenCodeConfig(env.HOME)
  if (configHome(env) !== configHome(runtimeEnv)) removeSharedConfigLink(env)
  const source = configHome(env)
  removeStaleHomes(tmpdir())
  const home = mkdtempSync(join(tmpdir(), `${PREFIX}${process.pid}-`))
  try {
    let entries = []
    try {
      entries = readdirSync(source)
    } catch {}
    for (const name of entries) {
      if (name === 'opencode') continue
      try {
        link(join(source, name), join(home, name))
      } catch {
        // An entry that cannot be linked is left out; OpenCode itself never reads it.
      }
    }
    mkdirSync(join(home, 'opencode'), { mode: 0o700 })
    writeFileSync(
      join(home, 'opencode', 'opencode.json'),
      JSON.stringify(openCodeProviderSettings(join(configHome(runtimeEnv), 'opencode'))),
      { mode: 0o600 },
    )
    skipPluginInstall(join(home, 'opencode'))
  } catch (error) {
    rmSync(home, { recursive: true, force: true })
    throw error
  }
  const { OPENCODE_CONFIG: _file, OPENCODE_CONFIG_DIR: _dir, ...rest } = env

  return {
    env: { ...rest, XDG_CONFIG_HOME: home },
    close: () => rmSync(home, { recursive: true, force: true }),
  }
}
