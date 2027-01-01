// What an agent runs on this computer may be written for Node, which most people do not have. The app
// runs on one, so a command finds it under the usual name, after any the person installed.
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { userInfo } from 'node:os'
import path from 'node:path'

// The program's path comes from the environment: cmd.exe reads a file in the system's code page, and a
// person's folder can have an accent.
const FILES =
  process.platform === 'win32'
    ? {
        'node.cmd':
          '@echo off\r\nsetlocal\r\nset ELECTRON_RUN_AS_NODE=1\r\n"%MEXERICA_NODE%" %*\r\n',
      }
    : { node: '#!/bin/sh\nELECTRON_RUN_AS_NODE=1 exec "$MEXERICA_NODE" "$@"\n' }

/** Beside the programs Mexerica downloads (apps/runtime/image/mexerica/fetched-program.mjs). */
function ownNodeFolder(home: string): string {
  if (process.platform === 'win32')
    return path.join(home, 'AppData', 'Local', 'Mexerica', 'node-command')
  if (process.platform === 'darwin')
    return path.join(home, 'Library', 'Application Support', 'Mexerica', 'node-command')

  return path.join(home, '.local', 'share', 'mexerica', 'node-command')
}

export function ownNodeEnv(
  program: string = process.execPath,
  searchPath = process.env.PATH,
  home = userInfo().homedir,
): Record<string, string> {
  const folder = ownNodeFolder(home)

  try {
    for (const [name, text] of Object.entries(FILES)) {
      const file = path.join(folder, name)

      if (existsSync(file) && readFileSync(file, 'utf8') === text) continue
      mkdirSync(folder, { recursive: true })
      writeFileSync(file, text)
      chmodSync(file, 0o755)
    }
  } catch {
    return {}
  }

  return {
    MEXERICA_NODE: program,
    PATH: [searchPath, folder].filter(Boolean).join(path.delimiter),
  }
}
