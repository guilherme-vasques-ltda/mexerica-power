export { BrowserWindow, dialog, globalShortcut, ipcMain, powerMonitor, session } from 'electron'
export const systemPreferences = {
  getMediaAccessStatus: () => 'granted',
  askForMediaAccess: () => { throw Error('no physical microphone') }
}
