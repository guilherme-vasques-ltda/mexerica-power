import type { ChromePagePreference } from '../../shared/mexerica/skyberga-chrome-permission.ts'

type Consent = ChromePagePreference & { sites: readonly string[] }
type Stored = {
  write: (next: Consent) => Promise<void>
  removeAccess: () => Promise<void>
}
type Request = {
  mode: 'act' | 'show' | 'background'
  source: 'panel' | 'saved' | 'watch' | 'agent'
  origin: string
}

const off: Consent = { enabled: false, scope: 'selected', sites: [] }

function covers(consent: Consent, origin: string): boolean {
  return consent.enabled && (consent.scope === 'all' || consent.sites.includes(origin))
}

export function pageConsent(
  keeps: Stored,
  permission: (origin: string) => Promise<boolean>,
  changed: () => void,
) {
  let local = off
  let desktop = off
  let generation = 0
  let pending = Promise.resolve()

  return {
    syncDesktop(value: Consent | null) {
      desktop = value ? { ...value, sites: [...value.sites] } : off
      generation++
      changed()
    },
    async changeLocal(value: Consent) {
      const mine = ++generation
      const next = { ...value, sites: [...value.sites] }

      local = { ...next, enabled: false }
      changed()
      const save = pending.then(async () => keeps.write(next))

      pending = save.catch(() => {})
      try {
        await save
      } catch {
        if (!next.enabled) await keeps.removeAccess().catch(() => {})

        return false
      }
      if (mine !== generation) return false
      local = next
      changed()

      return true
    },
    async checked(input: Request) {
      const mine = generation
      const { mode, origin, source } = input
      let revoked = false
      const still = () =>
        !revoked &&
        generation === mine &&
        mode === 'act' &&
        source === 'panel' &&
        covers(local, origin) &&
        covers(desktop, origin)

      const check = async () => {
        if (!still() || !(await permission(origin).catch(() => false)) || !still()) revoked = true

        return !revoked
      }

      return (await check()) ? check : null
    },
  }
}
