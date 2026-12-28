import { createContext } from 'react'

/** Undefined in the standalone picker, null while the Catalog mounts. */
export const CategorySlot = createContext<HTMLDivElement | null | undefined>(undefined)
