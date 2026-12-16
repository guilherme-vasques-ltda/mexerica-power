import { existsSync } from 'node:fs'
import path from 'node:path'

import { app } from 'electron'

export function chromeExtensionPath(): string | undefined {
  const root = app.isPackaged
    ? path.join(process.resourcesPath, 'chrome-extension')
    : path.join(app.getAppPath(), 'build', 'chrome-extension')
  const files = [
    'manifest.json',
    'service-worker.js',
    'content.js',
    'popup.html',
    'popup.js',
    'popup.css',
  ]

  return files.every((name) => existsSync(path.join(root, name))) ? root : undefined
}
