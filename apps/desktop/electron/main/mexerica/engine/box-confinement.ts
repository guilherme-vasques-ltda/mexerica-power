import { lstat, realpath } from 'node:fs/promises'
import { createRequire } from 'node:module'

export const boxConfinementFile = '/opt/mexerica-box/box-confinement.node'

type Confinement = {
  protectHost: () => unknown
  checkHost: () => unknown
}

let confinement: Confinement | undefined
const failed = () => new Error('Box host confinement could not be verified.')

export async function protectBoxHost() {
  try {
    if (process.platform !== 'linux') throw failed()
    const [artifact, resolved] = await Promise.all([
      lstat(boxConfinementFile),
      realpath(boxConfinementFile),
    ])

    if (
      resolved !== boxConfinementFile ||
      !artifact.isFile() ||
      artifact.uid !== 0 ||
      (artifact.mode & 0o6022) !== 0
    )
      throw failed()
    const guard = createRequire(import.meta.url)(boxConfinementFile) as Confinement

    if (guard.protectHost() !== true || guard.checkHost() !== true) throw failed()
    confinement = guard
  } catch {
    throw failed()
  }
}

export function requireProtectedBoxHost() {
  if (confinement?.checkHost() !== true) throw failed()
}
