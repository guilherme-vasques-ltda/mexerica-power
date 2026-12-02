import { boxPaywall, openBoxPaywall } from '../views/settings/boxPaywallStore.ts'

type Phase = 'idle' | 'creating' | 'checkout'

export function createBoxRental(teamId: string) {
  let phase: Phase = 'idle'
  let available = false
  let windowScope: object | undefined
  let resume: (() => void) | undefined
  let confirm: (() => void) | undefined
  const listeners = new Set<() => void>()

  const setPhase = (next: Phase) => {
    if (phase === next) return
    phase = next
    for (const notify of listeners) notify()
  }
  const resumeWhenAvailable = () => {
    if (!windowScope || !available || !resume) return
    const create = resume

    resume = undefined
    setPhase('creating')
    create()
  }

  return {
    phase: () => phase,
    subscribe: (notify: () => void) => {
      listeners.add(notify)

      return () => listeners.delete(notify)
    },
    open: () => {
      windowScope ??= {}
    },
    close: () => {
      windowScope = undefined
      resume = undefined
      if (confirm && boxPaywall.current()?.retry === confirm) boxPaywall.close()
      confirm = undefined
      setPhase('idle')
    },
    setAvailable: (next: boolean) => {
      available = next
      resumeWhenAvailable()
    },
    async submit(
      create: () => Promise<{ deviceId: string }>,
      onCreated: (deviceId: string) => void,
      onError: (error: unknown) => void,
      usePaywall: boolean,
    ) {
      const owner = windowScope

      if (!owner || !available || phase !== 'idle') return
      const paid = () => {
        if (owner !== windowScope || confirm !== paid) return
        confirm = undefined
        resume = () => void run(false)
        resumeWhenAvailable()
      }
      const dismissed = () => {
        if (owner !== windowScope || confirm !== paid) return
        confirm = undefined
        setPhase('idle')
      }
      const run = async (allowPaywall: boolean) => {
        try {
          const made = await create()

          if (owner === windowScope) onCreated(made.deviceId)
        } catch (error) {
          if (owner !== windowScope) return
          if (allowPaywall && openBoxPaywall(teamId, error, paid, dismissed)) {
            confirm = paid
            setPhase('checkout')

            return
          }
          onError(error)
        }
        if (owner === windowScope) setPhase('idle')
      }

      setPhase('creating')
      await run(usePaywall)
    },
  }
}

export type BoxRental = ReturnType<typeof createBoxRental>
