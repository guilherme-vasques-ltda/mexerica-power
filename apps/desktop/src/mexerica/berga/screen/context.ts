import { createContext } from 'react'

/** True in Berga's own chat with the new screen on; every other chat keeps what it had. */
export const BergaScreenContext = createContext(false)

/** A message's actions: on hover and keyboard focus, and always where there is no hover. */
export const ACTIONS_ON_HOVER =
  'opacity-0 group-hover/message:opacity-100 group-focus-within/message:opacity-100 [@media(hover:none)]:opacity-100 transition-opacity motion-reduce:transition-none'
