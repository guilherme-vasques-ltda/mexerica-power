// The fates catalog.ts gives each inherited collection on erasure (MEP-183).
export type Fate =
  | { by: string; rest?: string }
  | { parent: string }
  | { pending: string }
  | { expires: string }
  | { kept: string }
  | { none: string }
  | { external: string }

/** Erased by this domain; `rest` is a part no domain erases yet, which holds the receipt. */
export const by = (domain: string, rest?: string): Fate => ({
  by: domain,
  ...(rest ? { rest } : {}),
})
/** The row the job is about, erased last. */
export const parent = (why: string): Fate => ({ parent: why })
/** No eraser yet: what the plan asks for. */
export const pending = (plan: string): Fate => ({ pending: plan })
export const expires = (how: string): Fate => ({ expires: how })
export const kept = (why: string): Fate => ({ kept: why })
/** Holds nothing of this kind. */
export const none = (why: string): Fate => ({ none: why })
/** Not this server's data: never touched. */
export const external = (why: string): Fate => ({ external: why })
