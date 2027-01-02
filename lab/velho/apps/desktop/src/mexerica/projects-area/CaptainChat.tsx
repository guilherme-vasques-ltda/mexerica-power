import { X } from 'lucide-react'
import { useRef, useState } from 'react'

import { AppSelect } from '../../components/ui/select'
import { t } from '../../i18n'
import { ProviderMark } from '../plugins/ProviderMark'

import { sendToCaptain, stopCaptain } from './captain-chat-client'
import { useCaptainChat } from './useCaptainChat'

type Review = { text: string; key: string; captain: string; name: string }

/** The person talking straight to a captain of the linked Capy project. No Bot reads it, nothing
 *  is kept here, and each message goes out only after the person checks the text and recipient. */
export function CaptainChat({
  teamId,
  connectionId,
  draft = '',
  onClose,
}: {
  teamId: string
  connectionId: string
  draft?: string
  onClose: () => void
}) {
  const chat = useCaptainChat(teamId, connectionId)
  const captain = chat.captain
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const [review, setReview] = useState<Review | null>(null)
  const [stopping, setStopping] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const busy = useRef(false)
  const text = captain ? (drafts[captain.id] ?? draft) : ''
  const setText = (value: string) => captain && setDrafts({ ...drafts, [captain.id]: value })

  const send = async () => {
    if (!review || busy.current) return
    busy.current = true
    setProblem(null)
    try {
      await sendToCaptain(teamId, connectionId, review.captain, review.text, review.key)
      setDrafts({ ...drafts, [review.captain]: '' })
      setReview(null)
      chat.nudge()
    } catch {
      setProblem(t('Could not send. Try again: it will not be sent twice.'))
    } finally {
      busy.current = false
    }
  }
  const stop = async () => {
    if (!captain || busy.current) return
    busy.current = true
    setProblem(null)
    try {
      await stopCaptain(teamId, connectionId, captain.id)
      setStopping(false)
      chat.nudge()
    } catch {
      setProblem(t('Could not stop the reply. It may still be working.'))
    } finally {
      busy.current = false
    }
  }

  return (
    <aside className="projects-chat" aria-label={t('Talk to the captain')}>
      <header className="projects-chat-head">
        <ProviderMark provider="capy" />
        <h2>{t('Talk to the captain')}</h2>
        <button type="button" aria-label={t('Close')} onClick={onClose}>
          <X aria-hidden className="size-4" />
        </button>
      </header>
      {chat.loading && <p className="text-tertiary">{t('Loading…')}</p>}
      {chat.unavailable && <p role="alert">{t('Could not read the captains right now.')}</p>}
      {!chat.loading && !chat.unavailable && !captain && (
        <p className="text-tertiary">{t('This Capy project has no captain yet.')}</p>
      )}
      {captain && (
        <>
          <AppSelect
            size="sm"
            ariaLabel={t('Captain')}
            value={captain.id}
            onValueChange={(value) => {
              setReview(null)
              chat.choose(value)
            }}
            options={chat.captains.map((item) => ({
              value: item.id,
              label: `${item.face ?? ''} ${item.name}`.trim(),
            }))}
          />
          {captain.needsYou && (
            <p className="projects-chat-ask" role="status">
              {captain.ask
                ? captain.ask
                : t('A decision waits for you that has to be made in Capy.')}
            </p>
          )}
          <div className="projects-chat-lines">
            {chat.older && (
              <button type="button" className="projects-act" onClick={() => void chat.loadOlder()}>
                {t('See earlier messages')}
              </button>
            )}
            {chat.partial && (
              <p className="text-tertiary">
                {t('This conversation is long; its newest messages may be missing here.')}
              </p>
            )}
            {chat.lines.map((line) => (
              <p key={line.id} className="projects-chat-line" data-from={line.from}>
                <span className="projects-chat-who">
                  {line.from === 'captain' ? captain.name : (line.author ?? t('You'))}
                </span>
                {line.text}
              </p>
            ))}
            {chat.failed && <p role="alert">{t('Could not read the conversation right now.')}</p>}
          </div>
          {(captain.status === 'working' || chat.lines.at(-1)?.from === 'person') &&
            (stopping ? (
              <div className="projects-confirm" role="group" aria-label={t('Stop the reply')}>
                <p>{t('Stop the captain’s current reply? Its crew keeps working.')}</p>
                <div className="flex gap-2">
                  <button
                    type="button"
                    className="plugin-button primary"
                    onClick={() => void stop()}
                  >
                    {t('Stop the reply')}
                  </button>
                  <button
                    type="button"
                    className="plugin-button"
                    onClick={() => setStopping(false)}
                  >
                    {t('Cancel')}
                  </button>
                </div>
              </div>
            ) : (
              <button type="button" className="projects-act" onClick={() => setStopping(true)}>
                {t('Stop the reply')}
              </button>
            ))}
          {review ? (
            <div className="projects-confirm" role="group" aria-label={t('Check before sending')}>
              <p>{t('Send to {name}:', { name: review.name })}</p>
              <p className="projects-reply">{review.text}</p>
              <div className="flex gap-2">
                <button type="button" className="plugin-button primary" onClick={() => void send()}>
                  {t('Send')}
                </button>
                <button type="button" className="plugin-button" onClick={() => setReview(null)}>
                  {t('Edit')}
                </button>
              </div>
            </div>
          ) : (
            <form
              className="projects-chat-compose"
              onSubmit={(event) => {
                event.preventDefault()
                if (!text.trim()) return
                setReview({
                  text: text.trim(),
                  key: crypto.randomUUID(),
                  captain: captain.id,
                  name: captain.name,
                })
              }}
            >
              <textarea
                value={text}
                maxLength={4000}
                rows={3}
                onChange={(event) => setText(event.target.value)}
                placeholder={t('Write to {name}', { name: captain.name })}
                aria-label={t('Message to the captain')}
              />
              <button type="submit" className="plugin-button" disabled={!text.trim()}>
                {t('Review')}
              </button>
            </form>
          )}
          {problem && <p role="alert">{problem}</p>}
        </>
      )}
    </aside>
  )
}
