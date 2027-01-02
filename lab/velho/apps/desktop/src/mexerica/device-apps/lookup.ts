export type Lookup = { isError: boolean; isPending: boolean; refetch: () => unknown }

/** Several lookups shown as one: loading until all answer, and a new try only of what failed. */
export function together(...lookups: Lookup[]): Lookup {
  const failed = lookups.filter(({ isError }) => isError)

  return {
    isError: failed.length > 0,
    isPending: lookups.some(({ isPending }) => isPending),
    refetch: () => Promise.all(failed.map((lookup) => lookup.refetch())),
  }
}
