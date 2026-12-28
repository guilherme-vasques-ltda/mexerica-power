import { useEffect, useRef } from 'react'

import { t } from '../../i18n'

export function ReplyAnnouncement({
  name,
  reply,
  running,
}: {
  name: string
  reply?: string
  running?: boolean
}) {
  const region = useRef<HTMLSpanElement>(null)
  const previous = useRef({ running, reply })

  useEffect(() => {
    const before = previous.current

    previous.current = { running, reply }
    if (!region.current) return
    if (running || !reply) region.current.textContent = ''
    else if (before.running || (running === undefined && before.reply !== reply)) {
      region.current.textContent = `${name}: ${t('Reply finished')}`
    }
  }, [name, reply, running])

  return (
    <span ref={region} role="status" aria-live="polite" aria-atomic="true" className="sr-only" />
  )
}
