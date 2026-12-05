import { Square, Volume2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { toast } from '../../components/ui/toast'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { t } from '../../i18n'

import { readAloud, readAloudVoice, savedReadAloudVoice, stopReading } from './read-aloud'
import { useVoiceCapabilities, useVoiceKeys } from './use-voice'

/** "Listen" under a Bot's reply, shown only while the server offers voice. */
export function ReadAloudButton({ text }: { text: string }) {
  const user = useCurrentUser()
  const voice = useVoiceCapabilities(user?.id ?? '')
  const [, changed] = useState(0)
  const chosen = savedReadAloudVoice(user?.id ?? '')
  const keys = useVoiceKeys(user?.id ?? '', Boolean(voice) && chosen !== 'device')
  const [reading, setReading] = useState(false)
  const run = useRef(0)

  useEffect(() => {
    // A choice made in another window applies here too.
    const refresh = () => changed((count) => count + 1)

    window.addEventListener('storage', refresh)

    return () => {
      window.removeEventListener('storage', refresh)
      run.current += 1
    }
  }, [])

  if (!user || !voice || !text.trim()) return null
  const label = reading ? t('Stop reading') : t('Read aloud')

  const toggle = () => {
    run.current += 1
    if (reading) {
      stopReading()
      setReading(false)

      return
    }
    const mine = run.current

    setReading(true)
    // Read at the click, so a voice changed since this button rendered is never billed.
    readAloud(text, readAloudVoice(savedReadAloudVoice(user.id), voice, keys))
      .catch((err: unknown) => toast.apiError(t('Could not read the reply aloud'), err))
      .finally(() => {
        if (run.current === mine) setReading(false)
      })
  }

  return (
    <button
      type="button"
      onClick={toggle}
      title={label}
      aria-label={label}
      aria-pressed={reading}
      className="flex h-7 w-7 items-center justify-center rounded-md text-tertiary transition-colors hover:bg-state-hover hover:text-main outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-line-focus"
    >
      {reading ? (
        <Square className="h-3.5 w-3.5" strokeWidth={1.8} />
      ) : (
        <Volume2 className="h-3.5 w-3.5" strokeWidth={1.8} />
      )}
    </button>
  )
}
