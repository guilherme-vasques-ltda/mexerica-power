import { queryClient } from '../../lib/query/client'

/** In the key of everything read from the pages service: the cards in the chat and My pages. */
export const PAGES_KEY = 'mexerica-pages'

/** A change made in one place shows in the others. */
export const refreshPages = () =>
  queryClient.invalidateQueries({ predicate: ({ queryKey }) => queryKey.includes(PAGES_KEY) })
