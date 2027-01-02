import { createContext, useContext } from 'react'

const folded = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

/** What the person looks for in a page of settings. Null shows the page as it is. */
export const SettingsFind = createContext<string | null>(null)
/** What they typed, or null while there is nothing to look for. */
export const findOf = (typed: string) => folded(typed.trim()) || null

/** Whether a part of the page has what is looked for, and the mark it then carries. */
export function useFound(...texts: unknown[]) {
  const find = useContext(SettingsFind)
  const here =
    find !== null && texts.some((text) => typeof text === 'string' && folded(text).includes(find))

  return { find, here, mark: here || undefined }
}
/** A group leaves the page with the last of its settings. */
export const ONLY_FOUND = '[&:not(:has([data-found]))]:hidden'
