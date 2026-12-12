// Mexerica: OpenCode's own shell is off for a bot unless the person running the runtime turns it
// on with MEXERICA_OPENCODE_SHELL=ask in the agent's environment (openab's [agent.env]). Turned on,
// every command still asks, and the request goes through the app's approval rule like any other
// tool call. A session's environment cannot set this: only the runtime's own does.
//
// OpenCode applies the last permission rule that matches, so the shell rule is placed last, after
// any wildcard such as `*` that would otherwise decide it. The session configuration is read
// last among OpenCode's layers, so a project's opencode.json cannot turn the shell back on; on the
// compatible provider path the effective configuration is also checked for the denial.
export const OPENCODE_SHELL_ENV = 'MEXERICA_OPENCODE_SHELL'

export function openCodeShellPolicy(sessionConfig, runtimeEnv = {}) {
  let config
  try {
    config = JSON.parse(
      sessionConfig.OPENCODE_CONFIG_CONTENT ?? runtimeEnv.OPENCODE_CONFIG_CONTENT ?? '{}',
    )
  } catch {
    config = {}
  }
  if (config === null || typeof config !== 'object' || Array.isArray(config)) config = {}
  const rules =
    typeof config.permission === 'string' ? { '*': config.permission } : { ...config.permission }
  delete rules.bash
  rules.bash = runtimeEnv[OPENCODE_SHELL_ENV] === 'ask' ? 'ask' : 'deny'

  return {
    ...sessionConfig,
    OPENCODE_CONFIG_CONTENT: JSON.stringify({ ...config, permission: rules }),
  }
}
