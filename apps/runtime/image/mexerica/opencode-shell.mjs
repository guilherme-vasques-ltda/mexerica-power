// Mexerica: OpenCode's own shell is off for a bot unless the person running the runtime turns it
// on with MEXERICA_OPENCODE_SHELL=ask in the agent's environment (openab's [agent.env]). Turned on,
// every command still asks, and the request goes through the app's approval rule like any other
// tool call. A session's environment cannot set this: only the runtime's own does.
//
// The project the bot works in is content from outside, which the model can also write, so its
// OpenCode configuration (opencode.json, .opencode/ with its agents and plugins) is not read.
// OpenCode applies the last permission rule that matches, and an agent's own rules come after the
// global ones: the shell rule is placed last, globally and in every agent's rules, after any
// wildcard such as `*` that would otherwise decide it. On the compatible provider path the
// effective configuration is also checked for the denial.
//
// A plugin runs inside OpenCode and can change any of this. OpenCode 1.x skips every plugin it
// would load from a configuration (OPENCODE_PURE, the variable --pure sets). 2.x has no such
// switch, so it does not start while its global configuration names or holds a plugin.
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

export const OPENCODE_SHELL_ENV = 'MEXERICA_OPENCODE_SHELL'

// OpenCode's built-in agents, whose rules are not in the configuration unless a layer names them.
const BUILT_IN_AGENTS = ['build', 'plan', 'general', 'explore']

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)

function withShellRule(permission, rule) {
  const rules = typeof permission === 'string' ? { '*': permission } : { ...permission }
  delete rules.bash
  rules.bash = rule
  return rules
}

export function openCodeShellPolicy(sessionConfig, runtimeEnv = {}) {
  let config
  try {
    config = JSON.parse(
      sessionConfig.OPENCODE_CONFIG_CONTENT ?? runtimeEnv.OPENCODE_CONFIG_CONTENT ?? '{}',
    )
  } catch {
    config = {}
  }
  if (!isObject(config)) config = {}
  const rule = runtimeEnv[OPENCODE_SHELL_ENV] === 'ask' ? 'ask' : 'deny'
  const agents = isObject(config.agent) ? { ...config.agent } : {}
  for (const name of new Set([...BUILT_IN_AGENTS, ...Object.keys(agents)])) {
    const agent = isObject(agents[name]) ? agents[name] : {}
    agents[name] = { ...agent, permission: withShellRule(agent.permission, rule) }
  }

  return {
    ...sessionConfig,
    OPENCODE_DISABLE_PROJECT_CONFIG: '1',
    OPENCODE_PURE: '1',
    OPENCODE_CONFIG_CONTENT: JSON.stringify({
      ...config,
      agent: agents,
      permission: withShellRule(config.permission, rule),
    }),
  }
}

const PLUGIN_DIRS = ['plugin', 'plugins']
const CONFIG_FILES = ['opencode.json', 'opencode.jsonc', 'config.json']

/** Throws when OpenCode's global configuration names a plugin or holds one in its plugin folder. */
export function assertNoGlobalOpenCodePlugins(env) {
  const dirs = [
    join(env.XDG_CONFIG_HOME || join(env.HOME ?? '', '.config'), 'opencode'),
    ...(env.OPENCODE_CONFIG_DIR ? [env.OPENCODE_CONFIG_DIR] : []),
  ]
  const found = dirs.some(
    (dir) =>
      PLUGIN_DIRS.some((name) => {
        try {
          return readdirSync(join(dir, name)).length > 0
        } catch {
          return existsSync(join(dir, name))
        }
      }) ||
      CONFIG_FILES.some((name) => {
        try {
          return /"plugins?"\s*:/u.test(readFileSync(join(dir, name), 'utf8'))
        } catch {
          return false
        }
      }),
  )
  if (found)
    throw new Error(
      'OpenCode 2.x cannot start for a Bot while its global configuration has plugins. Remove them, or use OpenCode 1.x.',
    )
}
