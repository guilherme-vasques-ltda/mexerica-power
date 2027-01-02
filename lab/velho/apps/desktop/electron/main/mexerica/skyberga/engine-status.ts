// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The Skyberga settings card's engine line (MEP-1078): the bundled Cua Driver, its version, and
// the concrete reason it cannot act here. It only reads: nothing is installed or fetched.
import { execFile } from 'node:child_process'

import { availableRuntimeProgram } from '../../../mexerica/cli-host-paths.ts'
import { readEngineStatus } from '../../../../../../packages/skyberga/src/engine-status.ts'
import { bundleRoot } from '../../local-runtime/index.ts'

import type { EngineStatus } from '../../../../../../packages/skyberga/src/engine-status.ts'

const versionOf = (driver: string) =>
  new Promise<string>((resolve, reject) => {
    execFile(
      driver,
      ['--version'],
      {
        timeout: 3_000,
        killSignal: 'SIGKILL',
        maxBuffer: 4096,
        env: {
          ...process.env,
          CUA_DRIVER_RS_TELEMETRY_ENABLED: '0',
          CUA_DRIVER_RS_UPDATE_CHECK: '0',
        },
      },
      (error, stdout) =>
        error ? reject(new Error('The engine did not start', { cause: error })) : resolve(stdout),
    )
  })

export async function desktopEngineStatus(): Promise<EngineStatus> {
  // Loaded when the card asks, so wiring the settings never loads the screen host.
  const { readMacPermissions } = await import('../../mac-permissions.ts')

  return readEngineStatus({
    platform: process.platform,
    driver: () =>
      availableRuntimeProgram(
        bundleRoot(),
        process.platform === 'win32' ? 'cua-driver.exe' : 'cua-driver',
      ),
    developer: Boolean(process.env.NUPHOS_LOCAL_RUNTIME_DIR),
    version: versionOf,
    permissions: readMacPermissions,
  })
}
