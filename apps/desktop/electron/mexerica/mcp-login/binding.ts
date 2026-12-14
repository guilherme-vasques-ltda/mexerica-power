export function matchesDevice(
  localId: string,
  localKey: Uint8Array,
  registeredId: string,
  registeredKey: Uint8Array,
  enrolled: boolean,
  unlocked: boolean,
) {
  return (
    enrolled &&
    unlocked &&
    localId.length > 0 &&
    localId === registeredId &&
    localKey.length === 32 &&
    registeredKey.length === 32 &&
    localKey.some((byte) => byte !== 0) &&
    localKey.every((byte, index) => byte === registeredKey[index])
  )
}

export function matchesReadScope(approved: string[], granted: string[], ttl: number | null) {
  const received = new Set(granted)

  return (
    ttl !== null &&
    Number.isInteger(ttl) &&
    ttl > 0 &&
    ttl <= 900 &&
    approved.length > 0 &&
    approved.length <= 100 &&
    approved.length === granted.length &&
    received.size === approved.length &&
    new Set(approved).size === approved.length &&
    approved.every(
      (scope) =>
        scope.length <= 128 && /^(?:[a-zA-Z0-9_.-]+:)*read$/u.test(scope) && received.has(scope),
    )
  )
}
