import { createContext } from 'react'

const folded = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()

/** What the person looks for in a page of settings. Null shows the page as it is. */
export const SettingsFind = createContext<string | null>(null)
/** What they typed, or null while there is nothing to look for. */
export const findOf = (typed: string) => folded(typed.trim()) || null
/** Every setting is found while nothing is looked for. */
export const isFound = (find: string | null, ...texts: unknown[]) =>
  find === null || texts.some((text) => typeof text === 'string' && folded(text).includes(find))
/** A group leaves the page with the last of its settings. */
export const ONLY_FOUND = '[&:not(:has([data-found]))]:hidden'
