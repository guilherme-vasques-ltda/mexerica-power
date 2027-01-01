import { chmodSync, mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'

/** Where the packaged app puts the helper (`extraResources` in package.json) or a dev tree has it. */
export const helperScriptPath = (packaged: boolean, resourcesPath: string, appPath: string) =>
  path.join(packaged ? resourcesPath : appPath, 'resources', 'mexerica-credential.cjs')

const quote = (text: string) => `'${text.replaceAll("'", "'\\''")}'`

/**
 * A small program an agent can run by its path, without Node on its PATH: it starts the app's
 * own binary as Node on the helper. It holds paths only, never a key or the way to the counter.
 */
export const createHelperWrapper = (dir: string, execPath: string, script: string): string =>
  createNodeWrapper(dir, 'mexerica-credential', execPath, script)

/** A program at `dir`/`name` that runs `script` on `execPath` as Node. */
export function createNodeWrapper(
  dir: string,
  name: string,
  execPath: string,
  script: string,
): string {
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  if (process.platform === 'win32') {
    const file = path.join(dir, `${name}.cmd`)

    writeFileSync(
      file,
      // cmd reads the lines after chcp as UTF-8, which a path with accents is written in.
      `@echo off\r\nchcp 65001 >nul\r\nset ELECTRON_RUN_AS_NODE=1\r\n"${execPath}" "${script}" %*\r\n`,
    )

    return file
  }
  const file = path.join(dir, name)

  writeFileSync(
    file,
    `#!/bin/sh\nELECTRON_RUN_AS_NODE=1 exec ${quote(execPath)} ${quote(script)} "$@"\n`,
    { mode: 0o700 },
  )
  chmodSync(file, 0o700)

  return file
}
