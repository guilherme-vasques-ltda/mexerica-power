// Disposable proof, never merged. Joins the app's engine and the list into one file for Electron.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
const src = process.env.LAB_SRC, desk = src + '/apps/desktop', here = import.meta.dirname
const { rolldown } = await import(createRequire(createRequire(desk + '/package.json').resolve('vite')).resolve('rolldown'))
const hooks = readFileSync(here + '/hooks.mjs', 'utf8')
const stubs = new Function('return ' + hooks.slice(hooks.indexOf('const stubs = ') + 14, hooks.indexOf('const electron = ')))()
const main = desk + '/electron/'
const electron = `import e from 'electron-real'
const { app, screen, clipboard, shell, powerMonitor, powerSaveBlocker, Notification, Menu, globalShortcut, desktopCapturer, systemPreferences, BrowserWindow, ipcMain, session, nativeImage, net, dialog, safeStorage, nativeTheme, webContents, protocol, WebContentsView, Tray, crashReporter, autoUpdater, MessageChannelMain, utilityProcess, webFrameMain, View, BaseWindow, inAppPurchase, contentTracing, netLog, pushNotifications, ShareMenu, TouchBar, MenuItem } = e
export { app, screen, clipboard, shell, powerMonitor, powerSaveBlocker, Notification, Menu, globalShortcut, desktopCapturer, systemPreferences, BrowserWindow, ipcMain, session, nativeImage, net, dialog, safeStorage, nativeTheme, webContents, protocol, WebContentsView, Tray, crashReporter, autoUpdater, MessageChannelMain, utilityProcess, webFrameMain, View, BaseWindow, inAppPurchase, contentTracing, netLog, pushNotifications, ShareMenu, TouchBar, MenuItem }
export default e`
const bundle = await rolldown({
  input: here + '/visto.mjs', platform: 'node', treeshake: false, external: ['electron-real'],
  plugins: [{
    name: 'prova',
    resolveId(id, from) {
      if (id === 'electron') return '\0electron'
      if (id.startsWith('@main/')) return main + id.slice(6)
      return null
    },
    load(id) {
      if (id === '\0electron') return electron
      if (id.startsWith(main) && stubs[id.slice(main.length)]) return { code: stubs[id.slice(main.length)], moduleType: 'js' }
      return null
    },
  }],
  onLog(level, log) { if (level === 'error' || log.code === 'UNRESOLVED_IMPORT') console.log(level, String(log.message).slice(0, 400)) },
})
const { output } = await bundle.generate({ format: 'esm', codeSplitting: false })
writeFileSync(process.argv[2], output[0].code.replaceAll("'electron-real'", "'electron'").replaceAll('"electron-real"', '"electron"'))
console.log('junto', output[0].code.length)
