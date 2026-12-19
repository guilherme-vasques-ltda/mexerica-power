// Provider variants most people never pick: batch-only routes and the free or TEE copies some
// gateways list next to the regular model. Hidden by default; each can be shown again.

export type ModelFilters = { batch: boolean; freeTee: boolean }

export const DEFAULT_MODEL_FILTERS: ModelFilters = { batch: true, freeTee: true }

export const isBatch = (id: string) => /:batch$/iu.test(id)
export const isFreeOrTee = (id: string) => /:(?:free|tee)$/iu.test(id)

export const hiddenByFilters = (id: string, filters: ModelFilters) =>
  (filters.batch && isBatch(id)) || (filters.freeTee && isFreeOrTee(id))

export type ModelKind = 'text' | 'image' | 'video' | 'audio'

export const MODEL_KINDS: readonly ModelKind[] = ['text', 'image', 'video', 'audio']

/** The kinds a list holds, in a fixed order; a model with no kind makes text. */
export const kindsIn = (models: readonly { kind?: ModelKind }[]) =>
  MODEL_KINDS.filter((kind) => models.some((row) => (row.kind ?? 'text') === kind))
