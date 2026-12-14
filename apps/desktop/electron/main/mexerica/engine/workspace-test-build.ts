import { macPins } from './mac-workspace-pins.ts'

declare const __MEXERICA_WORKSPACE_TEST__: boolean
declare const __MEXERICA_RESOURCES_TEST__: boolean
declare const __MEXERICA_TERMINAL_TEST__: boolean
declare const __MEXERICA_WORKSPACE_MAC_PINS__: unknown

export const nativePins =
  typeof __MEXERICA_WORKSPACE_MAC_PINS__ !== 'undefined' && __MEXERICA_WORKSPACE_MAC_PINS__
    ? macPins(__MEXERICA_WORKSPACE_MAC_PINS__)
    : null

export const workspaceTestBuild =
  typeof __MEXERICA_WORKSPACE_TEST__ !== 'undefined' &&
  __MEXERICA_WORKSPACE_TEST__ &&
  ((process.platform === 'linux' && process.arch === 'x64') ||
    (process.platform === 'darwin' && Boolean(nativePins)))

export const terminalTestBuild =
  workspaceTestBuild &&
  typeof __MEXERICA_TERMINAL_TEST__ !== 'undefined' &&
  __MEXERICA_TERMINAL_TEST__

export const resourceTestBuild =
  terminalTestBuild &&
  typeof __MEXERICA_RESOURCES_TEST__ !== 'undefined' &&
  __MEXERICA_RESOURCES_TEST__
