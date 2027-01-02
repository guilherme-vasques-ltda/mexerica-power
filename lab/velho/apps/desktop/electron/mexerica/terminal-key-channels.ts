// The question about the terminal's AI key and its setting (MEP-1735). The window learns which
// agents and addresses it is about, never the key.
import { TERMINAL_KEY_AGENTS } from '../../shared/mexerica/terminal-key.ts'
import { restartOwnAgents } from '../main/local-runtime/index.ts'

import { appWindow } from './app-window.ts'
import { terminalKey } from './terminal-key/electron.ts'

import type { TerminalKeyState } from '../../shared/mexerica/terminal-key.ts'
import type { IpcMainInvokeEvent } from 'electron'

const NOTHING: TerminalKeyState = { found: [] }

export const terminalKeyChannels = {
  'mexerica:terminal-key:get': (event: IpcMainInvokeEvent): Promise<TerminalKeyState> =>
    appWindow(event) ? terminalKey.state() : Promise.resolve(NOTHING),
  'mexerica:terminal-key:set': async (
    event: IpcMainInvokeEvent,
    allow: unknown,
  ): Promise<TerminalKeyState> => {
    if (!appWindow(event) || typeof allow !== 'boolean') return NOTHING
    const next = await terminalKey.choose(allow)

    // The answer is kept already; the agents starting again must not hold the window.
    void restartOwnAgents([...TERMINAL_KEY_AGENTS]).catch(() => {})

    return next
  },
}
