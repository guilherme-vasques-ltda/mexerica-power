import { contextBridge, ipcRenderer } from 'electron'
import { CORNER_PAGE_IPC } from '../../../shared/mexerica/skyberga-corner.ts'
import type {
  CornerBrowserPage,
  CornerBrowserView,
} from '../../../shared/mexerica/skyberga-corner.ts'

const language = process.argv.find((arg) => arg.startsWith('--mexerica-locale='))

if (language) localStorage.setItem('nuphos.locale', language.split('=')[1])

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
