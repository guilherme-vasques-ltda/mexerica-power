import { useState } from 'react'

import { toast } from '../components/ui/toast'

import { skillProblemText } from './skill-problem'

/** Runs one skill action at a time in a dialog; a failure is said in words, under `title`. */
export function useSkillRun(onError?: (err: unknown) => void) {
  const [pending, setPending] = useState(false)

  const run = async (title: string, action: () => Promise<void>, updating = false) => {
    setPending(true)
    try {
      await action()
    } catch (err) {
      onError?.(err)
      toast.apiError(title, err, { safeDescription: (code) => skillProblemText(code, updating) })
    } finally {
      setPending(false)
    }
  }

  return { pending, run }
}
