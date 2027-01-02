import { contextBridge, ipcRenderer } from 'electron'
import { CORNER_PAGE_IPC } from '../../../shared/mexerica/skyberga-corner.ts'
import type { AppearanceDocument } from './appearance-document.ts'
import type {
  CornerBrowserPage,
  CornerBrowserView,
} from '../../../shared/mexerica/skyberga-corner.ts'

const language = process.argv.find((arg) => arg.startsWith('--mexerica-locale='))
const dark = process.argv.find((arg) => /^--mexerica-dark=[01]$/.test(arg))

if (language) localStorage.setItem('nuphos.locale', language.split('=')[1])
if (dark) {
  const { document } = globalThis as unknown as { document: AppearanceDocument }
  let useDark = dark.endsWith('1')
  const apply = () =>
    document.documentElement?.setAttribute('data-skyberga-app-theme', useDark ? 'dark' : 'light')

  if (document.documentElement) apply()
  else document.addEventListener('DOMContentLoaded', apply, { once: true })
  ipcRenderer.on(
    'app:nativeThemeUpdated',
    (_event, value: { shouldUseDarkColors?: unknown } | null) => {
      if (typeof value?.shouldUseDarkColors !== 'boolean') return
      useDark = value.shouldUseDarkColors
      apply()
    },
  )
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
