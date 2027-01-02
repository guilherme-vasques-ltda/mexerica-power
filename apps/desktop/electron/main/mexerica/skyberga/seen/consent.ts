// Whether a picture of a window may go to the service behind the AI of a conversation. Asked once for
// each account and service, and never taken from silence.
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'

import { isBarDestination } from '../../../../../../../packages/skyberga/src/bar.ts'

type Saved = { on: boolean; services: Record<string, boolean> }

const fresh = (): Saved => ({ on: true, services: {} })

function readSaved(file: string): Saved {
  if (!existsSync(file)) return fresh()
  try {
    const { on, services } = JSON.parse(readFileSync(file, 'utf8')) as Partial<Saved>
    const known = Object.entries(services ?? {}).filter(([, yes]) => typeof yes === 'boolean')

    return { on: on === true, services: Object.fromEntries(known) }
  } catch {
    return { on: false, services: {} }
  }
}

/** `file`: where the choices of the account signed in now are kept. */
export function createSeenConsent(file: () => string) {
  function save(next: Saved) {
    const path = file()

    writeFileSync(`${path  }.new`, JSON.stringify(next), { mode: 0o600 })
    renameSync(`${path  }.new`, path)
  }

  return {
    on: () => readSaved(file()).on,
    /** Turned on again, a service the person had refused is asked about again. */
    turn(on: boolean) {
      const { services } = readSaved(file())
      const kept = Object.entries(services).filter(([, yes]) => yes)

      save({ on, services: on ? Object.fromEntries(kept) : services })
    },
    /** Null when it was not asked yet. */
    answer(service: string): boolean | null {
      const { on, services } = readSaved(file())

      if (!on || !isBarDestination(service)) return false

      return Object.hasOwn(services, service) ? services[service] : null
    },
    remember(service: string, yes: boolean) {
      const { on, services } = readSaved(file())

      save({ on, services: { ...services, [service]: yes } })
    },
  }
}
