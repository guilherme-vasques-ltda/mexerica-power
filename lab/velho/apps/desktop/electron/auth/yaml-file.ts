// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { randomUUID } from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'

import yaml from 'js-yaml'

import { mexericaPath } from '../../../../brand/protected-paths.ts'

/** The file's content, `{}` when empty, `null` when missing or unreadable. */
export async function readYaml<T extends object>(at: string): Promise<T | null> {
  const source = mexericaPath(at, 'Sign-in storage')

  try {
    return (yaml.load(await fs.readFile(source, 'utf-8')) as T | null) ?? ({} as T)
  } catch {
    return null
  }
}

/** Writes the file readable only by this user. Mexerica (MEP-1568): `beforeRename`, when given,
 *  runs once the new content is on disk and can stop it from taking the file's place. */
export async function writeYaml(
  at: string,
  value: object,
  beforeRename?: () => Promise<unknown>,
): Promise<void> {
  mexericaPath(at, 'Sign-in storage')
  const dir = mexericaPath(path.dirname(at), 'Sign-in storage')
  const file = path.join(dir, path.basename(at))

  await fs.mkdir(dir, { recursive: true, mode: 0o700 })
  // Written beside it, then renamed over it: a reader, or a crash, never sees
  // the file half written.
  const temp = `${file}.${randomUUID()}.tmp`

  try {
    // skipInvalid drops the fields left `undefined`.
    await fs.writeFile(temp, yaml.dump(value, { skipInvalid: true }), {
      encoding: 'utf-8',
      mode: 0o600,
    })
    await beforeRename?.()
    await fs.rename(temp, file)
  } catch (e) {
    await fs.rm(temp, { force: true })
    throw e
  }
}
