// A link to a conversation or a page of the app, opened in the browser. The workspace listens only
// once someone is signed in, so the address waits in this tab, also through a provider's sign-in.
import { ipcMain, webContents } from './electron.ts'

const KEY = 'mexerica.web.opened-link'
const { pathname, search, hash } = location

if (pathname.startsWith('/teams/')) {
  sessionStorage.setItem(KEY, `${pathname}${search}${hash}`)
  history.replaceState(null, '', '/')
}

ipcMain.on('deep-link:subscriber-ready', () => {
  const path = sessionStorage.getItem(KEY)

  if (path)
    webContents.send('deep-link:app-open', {
      deliveryId: 1,
      payload: { url: `${location.origin}${path}`, path },
    })
})
ipcMain.on('deep-link:ack', () => sessionStorage.removeItem(KEY))
