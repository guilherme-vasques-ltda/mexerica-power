import clsx from 'clsx'
import { CloudOff } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { MessageResponse } from '../../components/agent/MessageResponse'
import { ChatColumn } from '../../components/agent/panel/ChatColumn'
import { formatMessageTimestamp } from '../../components/agent/panel/streamText'
import { t } from '../../i18n'
import { useCodeFences } from '../code-detect/preference'

import type { KeptMessage } from '../../../shared/mexerica/kept-chats'

// The server usually answers before this, and then nothing needs saying.
const TELL_AFTER_MS = 1_500

/** The last messages of a chat as this computer kept them, to read until the server answers. */
export function KeptTranscript({ messages }: { messages: KeptMessage[] }) {
  const end = useRef<HTMLDivElement>(null)
  const [tell, setTell] = useState(false)

  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end' })
    const timer = window.setTimeout(() => setTell(true), TELL_AFTER_MS)

    return () => window.clearTimeout(timer)
  }, [])

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col" data-kept-transcript="">
      <div className="min-h-0 flex-1 overflow-y-auto scrollbar-thin pt-8 selectable">
        <ChatColumn className="flex flex-col gap-5 pb-6">
          {messages.map((message) => (
            <KeptMessageView key={message.id} message={message} />
          ))}
          <div ref={end} />
        </ChatColumn>
      </div>
      <ChatColumn className="min-h-12 pb-4">
        <p
          role="status"
          className="flex items-center justify-center gap-2 text-[12px] text-tertiary"
        >
          {tell && (
            <>
              <CloudOff
                className="size-3.5 shrink-0 text-action-primary"
                strokeWidth={1.8}
                aria-hidden="true"
              />
              {t(
                'These messages were saved on this computer. The chat updates when Mexerica connects.',
              )}
            </>
          )}
        </p>
      </ChatColumn>
    </div>
  )
}

function KeptMessageView({ message }: { message: KeptMessage }) {
  const withCodeFences = useCodeFences()
  const own = message.role === 'user'
  const at = message.at ? Date.parse(message.at) : NaN

  return (
    <div className={clsx('flex min-w-0 flex-col gap-1', own && 'items-end')}>
      {(message.author || !Number.isNaN(at)) && (
        <span className="text-[11px] text-tertiary">
          {[message.author, Number.isNaN(at) ? null : formatMessageTimestamp(at)]
            .filter(Boolean)
            .join(' · ')}
        </span>
      )}
      {message.text && (
        <div
          className={clsx(
            'min-w-0 max-w-full text-main',
            own &&
              'user-message-bubble max-w-[85%] rounded-2xl rounded-tr-md px-3.5 py-2 break-words',
          )}
        >
          <MessageResponse>{withCodeFences(message.text)}</MessageResponse>
        </div>
      )}
      {message.more && (
        <span className="text-[12px] text-tertiary">
          {t('The rest of this message appears when Mexerica connects.')}
        </span>
      )}
    </div>
  )
}
