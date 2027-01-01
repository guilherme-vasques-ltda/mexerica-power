import { contextBridge, ipcRenderer } from 'electron'
import {
  ISOLATED_DARK_ARG,
  NATIVE_THEME_EVENT,
} from '../../../shared/mexerica/isolated-appearance.ts'
import type { IsolatedAppearance } from '../../../shared/mexerica/isolated-appearance.ts'

export function exposeSkybergaAppearance() {
  const language = process.argv.find((arg) => arg.startsWith('--mexerica-locale='))
  const dark = process.argv
    .find((arg) => arg.startsWith(ISOLATED_DARK_ARG))
    ?.slice(ISOLATED_DARK_ARG.length)

  if (language) localStorage.setItem('nuphos.locale', language.split('=')[1])
  if (dark !== '0' && dark !== '1') return
  const appearance: IsolatedAppearance = {
    dark: dark === '1',
    subscribe(onDark) {
      const onTheme = (_event: unknown, value: { shouldUseDarkColors?: unknown } | null) => {
        if (typeof value?.shouldUseDarkColors === 'boolean') onDark(value.shouldUseDarkColors)
      }

      ipcRenderer.on(NATIVE_THEME_EVENT, onTheme)

      return () => {
        ipcRenderer.off(NATIVE_THEME_EVENT, onTheme)
      }
    },
  }

  contextBridge.exposeInMainWorld('mexericaSkybergaAppearance', appearance)
}
