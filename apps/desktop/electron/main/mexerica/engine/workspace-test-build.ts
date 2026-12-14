declare const __MEXERICA_WORKSPACE_TEST__: boolean
declare const __MEXERICA_TERMINAL_TEST__: boolean

export const workspaceTestBuild =
  typeof __MEXERICA_WORKSPACE_TEST__ !== 'undefined' &&
  __MEXERICA_WORKSPACE_TEST__ &&
  process.platform === 'linux' &&
  process.arch === 'x64'

export const terminalTestBuild =
  workspaceTestBuild &&
  typeof __MEXERICA_TERMINAL_TEST__ !== 'undefined' &&
  __MEXERICA_TERMINAL_TEST__
