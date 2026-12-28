// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useState } from 'react'

const KEY = 'mexerica.mail.compact-folders'

function read() {
  try {
    return localStorage.getItem(KEY) === '1'
  } catch {
    return false
  }
}

/** Whether the folder list is the short one, remembered on this computer. */
export function useCompactFolders() {
  const [compact, setCompact] = useState(read)
  const toggle = () => {
    setCompact(!compact)
    try {
      localStorage.setItem(KEY, compact ? '0' : '1')
    } catch {
      // The choice still holds until the page closes.
    }
  }

  return [compact, toggle] as const
}
