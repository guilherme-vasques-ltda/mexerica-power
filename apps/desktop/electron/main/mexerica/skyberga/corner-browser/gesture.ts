type Effect = 'read-only' | 'send' | 'delete' | 'pay' | 'unknown'

type Target = {
  token: string
  origin: string
  name: string
  effect: Effect
}

type Gesture = {
  owned: () => boolean
  read: () => Promise<Target | null>
  confirm: (target: Target, signal: AbortSignal) => Promise<boolean>
  activate: (target: Target, current: () => boolean) => Promise<boolean>
  signal: AbortSignal
  askedToPay: boolean
}

const same = (expected: Target, next: Target | null) =>
  next &&
  expected.token === next.token &&
  expected.origin === next.origin &&
  expected.name === next.name &&
  expected.effect === next.effect

export async function cornerGesture({
  owned,
  read,
  confirm,
  activate,
  signal,
  askedToPay,
}: Gesture): Promise<'observed' | 'cancelled' | 'manual' | 'unverified'> {
  const current = () => !signal.aborted && owned()

  if (!current()) return 'cancelled'
  try {
    const target = await read()

    if (!current()) return 'cancelled'
    if (!target || target.effect === 'unknown') return 'manual'
    if (target.effect === 'pay' && !askedToPay) return 'manual'
    if (target.effect !== 'read-only' && !(await confirm(target, signal))) return 'cancelled'
    if (!current()) return 'cancelled'
    if (!same(target, await read()) || !current()) return 'cancelled'
    const observed = await activate(target, current)

    return current() && observed ? 'observed' : 'unverified'
  } catch {
    return 'unverified'
  }
}
