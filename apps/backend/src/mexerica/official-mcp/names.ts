const key = (name: string) => name.normalize('NFC').toLowerCase()

/**
 * The name an account gets: the one wanted when no other account of the person has it, else the
 * first free "<wanted> N" from 2 ("Titanos", "Titanos 2", "Titanos 3"...).
 */
export function freeName(wanted: string, others: readonly string[]): string {
  const taken = new Set(others.map(key))

  if (!taken.has(key(wanted))) return wanted
  for (let n = 2; ; n++) {
    const candidate = `${wanted} ${String(n)}`

    if (!taken.has(key(candidate))) return candidate
  }
}
