// The Pi this app carries (local-runtime/mexerica/pi-package.mjs), which changes with the app: it
// runs on the app's own Node, so the computer needs neither Pi, npm nor Node. The server says who
// has it (pi-switch.ts).
import { existsSync } from 'node:fs'
import path from 'node:path'

import { createNodeWrapper } from '../../mexerica/agent-credentials/helper.ts'
import { bundledCli, bundledFirst } from '../local-runtime/agent-cli-find.ts'

const ENTRY = ['adapters', 'pi', 'pi', 'dist', 'bundle', 'cli.js']

let write: (() => string) | undefined

/**
 * Finds the Pi in `bundleRoot`. Called at every start: an update can move both the app's own program
 * and the bundle. A computer that had it on keeps it where there is no other Pi, for the
 * conversations it holds.
 */
export function includeBundledPi(bundleRoot: string, dataDir: string, execPath = process.execPath) {
  const entry = path.join(bundleRoot, ...ENTRY)
  const bin = path.join(dataDir, 'bin')

  delete bundledCli.pi
  bundledFirst.pi = false
  write = existsSync(entry) ? () => createNodeWrapper(bin, 'pi', execPath, entry) : undefined
  if (['pi', 'pi.cmd'].some((name) => existsSync(path.join(bin, name)))) bundledCli.pi = write?.()
}

/** Whether the Pi in this app runs before the computer's own. */
export function preferBundledPi(on: boolean) {
  if (on) bundledCli.pi ??= write?.()
  bundledFirst.pi = on
}

/** Whether this computer has, or once had, the Pi in this app. */
export const hasBundledPi = () => bundledCli.pi !== undefined
