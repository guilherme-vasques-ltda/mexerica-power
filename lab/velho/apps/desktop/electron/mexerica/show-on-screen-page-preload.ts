// The preload of the two "Show on screen" pages: the frozen screen and the floating panel.
import { contextBridge, ipcRenderer } from 'electron'

import type { PanelView, ShowOnScreenPageApi } from '../../shared/mexerica/show-on-screen.ts'

const call = (name: string, argument?: unknown) =>
  ipcRenderer.invoke(`show-on-screen-page:${name}`, argument)

const page: ShowOnScreenPageApi = {
  frame: () => call('frame'),
  painted: () => call('painted'),
  pick: (region) => call('pick', region),
  view: () => call('view'),
  onView: (listener) => {
    const handler = (_event: unknown, view: PanelView) => listener(view)

    ipcRenderer.on('show-on-screen-page:view', handler)

    return () => ipcRenderer.removeListener('show-on-screen-page:view', handler)
  },
  act: (action) => call('act', action),
  resize: (height) => call('resize', height),
}

contextBridge.exposeInMainWorld('showOnScreen', page)
