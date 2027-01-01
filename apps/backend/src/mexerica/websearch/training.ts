/**
 * The search services whose own terms let them train models on what is searched, also with the person's
 * key. This is the only list. Read on December 31, 2026: exa.ai/privacy-policy ("Query Data"),
 * parallel.ai/customer-terms ("Customer IP"), tavily.com/terms (6.5) and keenable.ai/terms ("AI Models").
 */
const TRAINS = new Set(['exa', 'parallel', 'tavily', 'keenable'])

export const trainsOnSearches = (service: string) => TRAINS.has(service)

/** The same, by the address the search goes to. */
export const trainsAt = (url: string) =>
  trainsOnSearches(new URL(url).hostname.split('.').at(-2) ?? '')
