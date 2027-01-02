import { useEffect, useRef } from 'react'

import { toast } from '../../components/ui/toast'

type Notice = string | undefined

/** The failures of signing in: each leaves when the person tries again. */
export function useSignInNotices(trying: boolean) {
  const shown = useRef<Notice>(undefined)

  useEffect(() => {
    if (trying && shown.current) toast.close(shown.current)
  }, [trying])

  return {
    error: (...args: Parameters<typeof toast.error>) => {
      shown.current = toast.error(...args)
    },
    apiError: (...args: Parameters<typeof toast.apiError>) => {
      shown.current = toast.apiError(...args)
    },
  }
}
