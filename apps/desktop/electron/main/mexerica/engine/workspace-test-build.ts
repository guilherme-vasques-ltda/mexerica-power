declare const __MEXERICA_WORKSPACE_TEST__: boolean

export const workspaceTestBuild =
  typeof __MEXERICA_WORKSPACE_TEST__ !== 'undefined' &&
  __MEXERICA_WORKSPACE_TEST__ &&
  process.platform === 'linux' &&
  process.arch === 'x64'
