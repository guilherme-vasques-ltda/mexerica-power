import { readFileSync, renameSync, writeFileSync } from 'node:fs'

import { DESKTOP_VERSION, olderDesktopVersion } from './desktop-feed-announcement.ts'

import type { DesktopRecovery } from './desktop-feed-recovery.ts'

type RecoveryMark = Pick<DesktopRecovery, 'epoch' | 'id' | 'minVersion' | 'publicKey'>
type State = { version: string; recovery?: RecoveryMark }

export type HighestVersion = {
  read: () => string | null
  write: (version: string) => void
  activate?: (policy: DesktopRecovery) => void
}

export function highestVersionFile(path: string): HighestVersion {
  const read = () => {
    let text: string

    try {
      text = readFileSync(path, 'utf8')
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null
      throw err
    }
    const { version, recovery } = JSON.parse(text) as Partial<State>

    if (typeof version !== 'string' || !DESKTOP_VERSION.test(version))
      throw new Error(`${path} names no valid version`)
    if (
      recovery !== undefined &&
      (!Number.isSafeInteger(recovery.epoch) ||
        recovery.epoch < 0 ||
        !/^[a-f0-9]{64}$/u.test(recovery.id) ||
        !DESKTOP_VERSION.test(recovery.minVersion) ||
        (recovery.publicKey !== null && typeof recovery.publicKey !== 'string'))
    )
      throw new Error(`${path} names no valid Desktop recovery policy`)

    return { version, recovery }
  }
  const write = (state: State) => {
    const next = `${path}.${process.pid}.tmp`

    writeFileSync(next, JSON.stringify(state))
    renameSync(next, path)
  }

  return {
    read: () => read()?.version ?? null,
    write: (version) => write({ version, recovery: read()?.recovery }),
    activate(policy) {
      const current = read()
      const prior = current?.recovery

      if (prior?.id === policy.id) return
      if (
        prior &&
        (policy.epoch <= prior.epoch ||
          olderDesktopVersion(policy.minVersion, prior.minVersion) ||
          (prior.publicKey !== null && policy.publicKey === prior.publicKey))
      )
        throw new Error('The Desktop recovery policy is older or conflicts with the saved policy')

      const version =
        policy.epoch === 0 && current && olderDesktopVersion(policy.minVersion, current.version)
          ? current.version
          : policy.minVersion

      write({ version, recovery: policy })
    },
  }
}
