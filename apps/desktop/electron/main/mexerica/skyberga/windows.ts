// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// What changes for Skyberga on Windows: one native helper does the work of the Mac's guard and executor.
import { execFile } from 'node:child_process'
import { join } from 'node:path'

import type { ServerConfig } from '../../local-runtime/cua-host.ts'

export const nativeHelper = (root: string, name: 'guard' | 'executor') =>
  join(
    root,
    process.platform === 'linux'
      ? 'skyberga-x11.py'
      : process.platform === 'win32'
        ? 'skyberga-windows.exe'
        : `skyberga-${name}`,
  )

/** The driver of this computer, with the helper letting go of what a cut step left down. */
export const windowsDriver = (config: ServerConfig | null, helper: string): ServerConfig | null =>
  config && {
    ...config,
    releaseInputOnInterrupt: () =>
      new Promise<void>((resolve, reject) => {
        execFile(helper, ['--release-input'], { timeout: 1500, killSignal: 'SIGKILL' }, (error) =>
          error ? reject(new Error('Input cleanup failed', { cause: error })) : resolve(),
        )
      }),
  }
