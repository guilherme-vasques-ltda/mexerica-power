import { useEffect, useRef, useState } from 'react'

/** Closes an ended session after a while, but never from under the pointer. */
export function useAutoClose(active: boolean, ms: number, onClose: () => void) {
  const [hovered, setHovered] = useState(false)
  const close = useRef(onClose)

  useEffect(() => {
    close.current = onClose
  }, [onClose])
  useEffect(() => {
    if (!active || hovered || ms <= 0) return
    const timer = setTimeout(() => close.current(), ms)

    return () => clearTimeout(timer)
  }, [active, hovered, ms])

  return {
    onPointerEnter: () => setHovered(true),
    onPointerLeave: () => setHovered(false),
  }
}
