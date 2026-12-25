// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useEffect, useRef } from 'react'

import type { RefObject } from 'react'

/** Once what was `open` closes, focus goes to `next`, or to `otherwise` when it cannot take it. */
export function useFocusBack(
  open: boolean,
  next: RefObject<HTMLElement | null>,
  otherwise?: RefObject<HTMLElement | null>,
) {
  const was = useRef(open)

  useEffect(() => {
    if (was.current && !open) {
      next.current?.focus()
      if (!next.current || document.activeElement !== next.current) otherwise?.current?.focus()
    }
    was.current = open
  }, [open, next, otherwise])
}
