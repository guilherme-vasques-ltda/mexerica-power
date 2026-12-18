// Provider variants most people never pick: batch-only routes and the free or TEE copies some
// gateways list next to the regular model. Hidden by default; each can be shown again.

export type ModelFilters = { batch: boolean; freeTee: boolean }

export const DEFAULT_MODEL_FILTERS: ModelFilters = { batch: true, freeTee: true }

export const isBatch = (id: string) => /:batch$/iu.test(id)
export const isFreeOrTee = (id: string) => /:(?:free|tee)$/iu.test(id)

export const hiddenByFilters = (id: string, filters: ModelFilters) =>
  (filters.batch && isBatch(id)) || (filters.freeTee && isFreeOrTee(id))
