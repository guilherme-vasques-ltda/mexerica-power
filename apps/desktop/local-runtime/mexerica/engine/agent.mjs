import { chmodSync, copyFileSync, constants, mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import {
  enginePackage,
  engineProvider,
  engineVersion,
} from '../../../electron/main/mexerica/engine/inventory.ts'
import { checkDesktopEngine } from './mac.mjs'

/** These files are inside the CLI's authenticated archive, never on the executable search path. */
export function stageAgentEngine(cache, out, target) {
  if (target !== 'linux-x64' && target !== 'linux-arm64')
    throw new Error('Unsupported agent target')
  checkDesktopEngine(cache)
  const directory = path.join(out, engineProvider)

  mkdirSync(directory)
  for (const name of [enginePackage.file, enginePackage.notices]) {
    copyFileSync(
      path.join(cache, engineProvider, name),
      path.join(directory, name),
      constants.COPYFILE_EXCL,
    )
    chmodSync(path.join(directory, name), 0o444)
  }
  checkDesktopEngine(out)
  const { file, sha256, notices, noticesSha256 } = enginePackage

  const inventory = path.join(out, 'engine-inventory.json')

  writeFileSync(
    inventory,
    JSON.stringify({ target, version: engineVersion, file, sha256, notices, noticesSha256 }),
    { flag: 'wx', mode: 0o444 },
  )
  chmodSync(inventory, 0o444)
}
