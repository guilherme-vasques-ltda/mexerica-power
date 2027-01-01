// Whether something is on screen. What is not, such as a panel a narrow window put away or the
// tab behind another, neither asks the server anything nor listens to the keyboard.
import { useEffect, useState } from 'react'

import type { RefObject } from 'react'

export function useSeen(element: RefObject<Element | null>) {
  const [seen, setSeen] = useState(true)

  useEffect(() => {
    const target = element.current

    if (!target || typeof IntersectionObserver !== 'function') return
    const observer = new IntersectionObserver((entries) => {
      const last = entries.at(-1)

      if (last) setSeen(last.isIntersecting)
    })

    observer.observe(target)

    return () => observer.disconnect()
  }, [element])

  return seen
}
