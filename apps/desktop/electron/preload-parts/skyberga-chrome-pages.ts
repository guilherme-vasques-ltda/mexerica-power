import {
  CHROME_PAGE_IPC,
  readChromePagePermission,
} from '../../shared/mexerica/skyberga-chrome-permission.ts'

import type { ChromePageSettingsBridge } from '../../shared/mexerica/skyberga-chrome-permission.ts'

type Ipc = {
  invoke: (channel: string, ...args: unknown[]) => Promise<unknown>
  on: (channel: string, listener: () => void) => unknown
  removeListener: (channel: string, listener: () => void) => unknown
}

export function chromePageSettingsBridge(ipc: Ipc): ChromePageSettingsBridge {
  return {
    state: () => ipc.invoke(CHROME_PAGE_IPC.state).then(readChromePagePermission, () => null),
    begin: (scope) =>
      ipc.invoke(CHROME_PAGE_IPC.begin, scope).then(
        (ok) => ok === true,
        () => false,
      ),
    disable: () => ipc.invoke(CHROME_PAGE_IPC.disable).then(readChromePagePermission, () => null),
    subscribe(listener) {
      ipc.on(CHROME_PAGE_IPC.changed, listener)

      return () => {
        ipc.removeListener(CHROME_PAGE_IPC.changed, listener)
      }
    },
  }
}
