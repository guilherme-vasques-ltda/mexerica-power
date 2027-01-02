// What was said: people by name, Agents' answers with whose AI they ran on, and the lines about
// who joined and what changed in how the Agents are told to work.
import { Avatar } from '../../components/Avatar'
import { MessageResponse } from '../../components/agent/MessageResponse'
import { Button } from '../../components/ui/button'
import { INLINE_LINK } from '../../components/ui/inline-link'
import { locale, t } from '../../i18n'
import { SpeakerFace } from '../chat/speaker'
import { mexeriquinhaArt } from '../mexeriquinhas'

import { PROJECT_SEAT } from '../../../shared/mexerica/project-talk'

import { mentionPattern } from './mentions'
import { noticesFor, rowsOf } from './notices'

import type { TalkAgent } from './agents'
import type { Talk, TalkMessage } from '../../../shared/mexerica/project-talk'

function guidanceText({ at, what, name }: NonNullable<Talk['guidance']>) {
  const when = new Date(at)
  const hour = when.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })
  const today = when.toDateString() === new Date().toDateString()
  const values = { name, time: hour, date: when.toLocaleDateString(locale) }

  if (what === 'rules')
    return today
      ? t('{name} changed the project’s Rules today at {time}.', values)
      : t('{name} changed the project’s Rules on {date} at {time}.', values)

  return today
    ? t('{name} changed the project’s Instructions today at {time}.', values)
    : t('{name} changed the project’s Instructions on {date} at {time}.', values)
}

function Said({ text, names }: { text: string; names: string[] }) {
  return (
    <p className="project-talk-said whitespace-pre-wrap">
      {text.split(mentionPattern(names)).map((part, index) =>
        // The split keeps each mention as an odd piece.
        index % 2 ? (
          <span key={`${index}:${part}`} className="font-semibold text-link">
            {part}
          </span>
        ) : (
          part
        ),
      )}
    </p>
  )
}

export function TalkLog({
  talk,
  userId,
  avatars,
  names,
  agents,
  onAskAgain,
  onChooseAi,
  onViewInstructions,
}: {
  talk: Talk
  userId: string
  /** Each person's picture, by id. */
  avatars: ReadonlyMap<string, string | undefined>
  /** The Agents a message may name. */
  names: string[]
  agents: TalkAgent[]
  onAskAgain: (message: TalkMessage, agentIds: string[]) => void
  onChooseAi: () => void
  onViewInstructions: () => void
}) {
  const notices = noticesFor(talk)

  return rowsOf(talk).map((row) => {
    if ('line' in row)
      return (
        <p key={row.key} className="project-talk-line">
          {row.line === 'joined' ? (
            t('{name} joined and can read the whole conversation.', { name: row.name })
          ) : row.line === 'opened' ? (
            t('The whole team can now read the whole conversation.')
          ) : (
            <>
              {guidanceText(row.guidance)}
              {row.guidance.what === 'instructions' && (
                <>
                  {' '}
                  <button type="button" className={INLINE_LINK} onClick={onViewInstructions}>
                    {t('View')}
                  </button>
                </>
              )}
            </>
          )}
        </p>
      )

    const { message } = row
    const { agentId } = message

    if (agentId) {
      const own = agents.find((agent) => agent.id === agentId)
      const name =
        agentId === PROJECT_SEAT ? t('Bot of the project') : message.agentName || (own?.name ?? '')

      return (
        <article key={row.key} className="project-talk-message">
          <SpeakerFace
            speaker={
              own ?? {
                id: agentId,
                name,
                avatar: agentId === PROJECT_SEAT ? 'base' : mexeriquinhaArt(agentId),
              }
            }
            size={28}
          />
          <div>
            <p className="project-talk-who">
              {name}{' '}
              <small>
                {message.userId === userId
                  ? t('on your AI')
                  : t('on {name}’s AI', { name: message.name.split(' ')[0]! })}
              </small>
            </p>
            <MessageResponse disableRawHtml disableDiagrams disableImages>
              {message.text}
            </MessageResponse>
          </div>
        </article>
      )
    }
    const notice = notices.get(message.id)

    return (
      <div key={row.key} className="space-y-3">
        <article className="project-talk-message">
          <Avatar
            src={avatars.get(message.userId)}
            name={message.name}
            size={28}
            className="rounded-full"
          />
          <div>
            <p className="project-talk-who">{message.name}</p>
            <Said text={message.text} names={names} />
          </div>
        </article>
        {notice?.computer && (
          <div role="status" className="project-talk-notice">
            <span>{t('Nobody answered: your computer is off.')}</span>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => onAskAgain(message, notice.computer!)}
            >
              {t('Ask again')}
            </Button>
          </div>
        )}
        {notice?.ai && (
          <div role="status" className="project-talk-notice">
            <span>{t('Choose an AI on your computer for Agents to answer.')}</span>
            <Button size="sm" variant="secondary" onClick={onChooseAi}>
              {t('Choose AI')}
            </Button>
          </div>
        )}
      </div>
    )
  })
}
