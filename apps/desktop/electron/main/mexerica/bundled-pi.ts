// The Pi this app carries (local-runtime/mexerica/pi-package.mjs), which changes with the app: it
// runs on the app's own Node, so the computer needs neither Pi, npm nor Node.
import { existsSync } from 'node:fs'
import path from 'node:path'

import { createNodeWrapper } from '../../mexerica/agent-credentials/helper.ts'
import { bundledCli } from '../local-runtime/agent-cli-find.ts'

const ENTRY = ['adapters', 'pi', 'pi', 'dist', 'bundle', 'cli.js']

/**
 * Makes the Pi in `bundleRoot` the one its agent runs. Called at every start: an update can move
 * both the app's own program and the bundle.
 */
export function includeBundledPi(bundleRoot: string, dataDir: string, execPath = process.execPath) {
  const entry = path.join(bundleRoot, ...ENTRY)

  if (!existsSync(entry)) return
  bundledCli.pi = createNodeWrapper(path.join(dataDir, 'bin'), 'pi', execPath, entry)
}
