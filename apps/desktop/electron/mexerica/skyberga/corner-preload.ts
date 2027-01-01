import { contextBridge, ipcRenderer } from 'electron'
import type { IsolatedAppearance } from '../../../shared/mexerica/isolated-appearance.ts'
import { CORNER_PAGE_IPC } from '../../../shared/mexerica/skyberga-corner.ts'
import type {
  CornerBrowserPage,
  CornerBrowserView,
} from '../../../shared/mexerica/skyberga-corner.ts'

const language = process.argv.find((arg) => arg.startsWith('--mexerica-locale='))
const dark = process.argv.find((arg) => /^--mexerica-dark=[01]$/.test(arg))

if (language) localStorage.setItem('nuphos.locale', language.split('=')[1])
if (dark) {
  const appearance: IsolatedAppearance = {
    dark: dark.endsWith('1'),
    subscribe(onDark) {
      const onTheme = (_event: unknown, value: { shouldUseDarkColors?: unknown } | null) => {
        if (typeof value?.shouldUseDarkColors === 'boolean') onDark(value.shouldUseDarkColors)
      }

      ipcRenderer.on('app:nativeThemeUpdated', onTheme)

      return () => {
        ipcRenderer.off('app:nativeThemeUpdated', onTheme)
      }
    },
  }

  contextBridge.exposeInMainWorld('mexericaSkybergaAppearance', appearance)
}

const page: CornerBrowserPage = {
  current: () => ipcRenderer.invoke(`${CORNER_PAGE_IPC}:current`),
  resize: (height) => ipcRenderer.invoke(`${CORNER_PAGE_IPC}:resize`, height),
  action: (action) => ipcRenderer.invoke(`${CORNER_PAGE_IPC}:action`, action),
  subscribe(listener) {
    const receive = (_event: unknown, view: CornerBrowserView) => listener(view)

    ipcRenderer.on(`${CORNER_PAGE_IPC}:view`, receive)

    return () => ipcRenderer.removeListener(`${CORNER_PAGE_IPC}:view`, receive)
  },
}

contextBridge.exposeInMainWorld('skybergaCornerPage', page)
