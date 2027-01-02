// The message box of a shared project's conversation: @ offers the person's own Agents, and the
// line below says who will answer, on whose AI.
import { ArrowUp, AtSign } from 'lucide-react'
import { useRef, useState } from 'react'

import { AppAlertDialog } from '../../components/ui/alert-dialog'
import { IconButton } from '../../components/ui/icon-button'
import { InputGroup, inputGroupControlClass } from '../../components/ui/input-group'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { ComposerCard } from '../chat/ComposerCard'
import { SpeakerFace } from '../chat/speaker'
import { ProjectError } from '../projects/client'

import { PROJECT_SEAT } from '../../../shared/mexerica/project-talk'

import { useCodeNotice } from './writes/useCodeNotice'

import { citedIn, typedAt } from './mentions'

import type { TalkAgent } from './agents'
import type { TalkSend } from '../../../shared/mexerica/project-talk'

const MAX_CHARS = 20_000

function sendFailed(error: unknown) {
  const code = error instanceof ProjectError ? error.code : undefined

  if (code === 'project_talk_busy') toast.error(t('Too many messages. Try again in a minute.'))
  else if (code === 'project_talk_full') toast.error(t('This conversation reached its size limit.'))
  else if (code === 'project_agent_unavailable')
    toast.error(t('Could not call the Agent. Try again.'))
  else toast.error(t('Could not send the message. Try again.'))
}

const namesOf = (agents: readonly TalkAgent[]) =>
  new Intl.ListFormat(document.documentElement.lang || undefined, { type: 'conjunction' }).format(
    agents.map((agent) => agent.name),
  )

export function TalkComposer({
  projectName,
  own,
  agents,
  cited,
  wholeTeam,
  codeProject,
  send,
}: {
  projectName: string
  /** The project's own Agent, which answers when nobody is cited. */
  own: TalkAgent
  /** The person's own Agents: nobody cites another person's. */
  agents: TalkAgent[]
  /** Those already asked here, which need no confirmation again. */
  cited: string[]
  /** Whether the whole team reads this conversation. */
  wholeTeam: boolean
  /** The project, when its Agents may read code. */
  codeProject?: string
  send: (message: TalkSend) => Promise<void>
}) {
  const [text, setText] = useState('')
  const [caret, setCaret] = useState(0)
  const [active, setActive] = useState(0)
  const [closed, setClosed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [confirming, setConfirming] = useState<TalkAgent[]>([])
  const box = useRef<HTMLTextAreaElement>(null)
  const notice = useCodeNotice(codeProject)
  const all = [own, ...agents]
  const ids = citedIn(all, text)
  const named = all.filter((agent) => ids.includes(agent.id))
  const answering = named.length ? named : [own]
  const at = closed ? null : typedAt(text, caret)
  const offered = at
    ? all.filter((agent) => agent.name.toLocaleLowerCase().startsWith(at.query.toLocaleLowerCase()))
    : []
  const chosen = Math.min(active, offered.length - 1)

  const put = (next: string, position: number) => {
    setText(next)
    setCaret(position)
    setClosed(false)
    setActive(0)
    requestAnimationFrame(() => {
      box.current?.focus()
      box.current?.setSelectionRange(position, position)
    })
  }
  const pick = (agent: TalkAgent) => {
    if (!at) return
    const head = `${text.slice(0, at.from)}@${agent.name} `

    put(head + text.slice(caret), head.length)
  }
  const deliver = async () => {
    setBusy(true)
    try {
      await send({
        messageId: crypto.randomUUID(),
        text: text.trim(),
        agentIds: answering.map((agent) => agent.id),
      })
      setText('')
      setCaret(0)
    } catch (error) {
      sendFailed(error)
    } finally {
      setBusy(false)
    }
  }
  const submit = () => {
    if (!text.trim() || busy) return
    const first = answering.filter(
      (agent) => agent.id !== PROJECT_SEAT && !cited.includes(agent.id),
    )

    notice.before(() => {
      if (first.length) setConfirming(first)
      else void deliver()
    })
  }
  const [before, after] = t('Who answers: {name}', { name: '\0' }).split('\0')
  const first = answering[0]!
  const dialogNames = namesOf(confirming)
  const one = confirming.length < 2

  return (
    <div className="project-talk-composer">
      {offered.length > 0 && (
        <ul role="listbox" aria-label={t('Cite an Agent')} className="project-talk-menu">
          {offered.map((agent, index) => (
            <li
              key={agent.id}
              role="option"
              aria-selected={index === chosen}
              // Before the box loses the caret.
              onMouseDown={(event) => {
                event.preventDefault()
                pick(agent)
              }}
              onMouseEnter={() => setActive(index)}
            >
              <SpeakerFace speaker={agent} size={24} />
              <span className="min-w-0 truncate">{agent.name}</span>
            </li>
          ))}
        </ul>
      )}
      <InputGroup className="surface-raised composer-surface rounded-[14px] bg-composer px-2.5 pb-2 pt-3">
        <ComposerCard
          editor={
            <textarea
              ref={box}
              rows={1}
              maxLength={MAX_CHARS}
              value={text}
              aria-label={t('Message {name}|project', { name: projectName })}
              placeholder={t('Message {name}|project', { name: projectName })}
              className={`project-talk-input ${inputGroupControlClass}`}
              onChange={(event) => {
                setText(event.target.value)
                setCaret(event.target.selectionStart)
                setClosed(false)
                setActive(0)
              }}
              onSelect={(event) => setCaret(event.currentTarget.selectionStart)}
              onBlur={() => setClosed(true)}
              onKeyDown={(event) => {
                if (event.nativeEvent.isComposing) return
                const move = { ArrowDown: 1, ArrowUp: -1 }[event.key]

                if (offered.length && move) {
                  event.preventDefault()
                  setActive((chosen + move + offered.length) % offered.length)
                } else if (offered.length && (event.key === 'Enter' || event.key === 'Tab')) {
                  event.preventDefault()
                  pick(offered[chosen]!)
                } else if (offered.length && event.key === 'Escape') {
                  event.preventDefault()
                  setClosed(true)
                } else if (event.key === 'Enter' && !event.shiftKey) {
                  event.preventDefault()
                  submit()
                }
              }}
            />
          }
          attach={
            <IconButton
              label={t('Cite an Agent')}
              icon={<AtSign aria-hidden />}
              onClick={() => {
                const head = text && !/\s$/u.test(text) ? `${text} @` : `${text}@`

                put(head, head.length)
              }}
            />
          }
          tools={
            <>
              <span className="me-2 text-[11.5px] text-tertiary">{t('only your Agents')}</span>
              <span className="flex min-w-0 flex-1 items-center gap-2 text-[12px] text-secondary">
                <SpeakerFace speaker={first} size={20} />
                <span className="min-w-0 truncate" aria-live="polite">
                  {before}
                  <span className="font-semibold text-main">
                    {t('{names}, on your AI', { names: namesOf(answering) })}
                  </span>
                  {after}
                </span>
              </span>
            </>
          }
          send={
            <IconButton
              label={t('Send')}
              icon={<ArrowUp aria-hidden />}
              disabled={!text.trim() || busy}
              onClick={submit}
            />
          }
        />
      </InputGroup>
      <p className="px-1 pt-1.5 text-[11.5px] text-tertiary">
        {t('Claude Code and Pi answer, on your computer. Another AI gets no answer.')}
      </p>
      {notice.dialog}
      <AppAlertDialog
        open={confirming.length > 0}
        icon={null}
        title={
          wholeTeam
            ? one
              ? t('{name} will answer for the whole team', { name: dialogNames })
              : t('{names} will answer for the whole team', { names: dialogNames })
            : one
              ? t('{name} will answer for everyone on the project', { name: dialogNames })
              : t('{names} will answer for everyone on the project', { names: dialogNames })
        }
        description={
          one
            ? t(
                'What {name} answers, including parts of its instructions, stays visible to whoever sees the project.',
                { name: dialogNames },
              )
            : t(
                'What they answer, including parts of their instructions, stays visible to whoever sees the project.',
              )
        }
        confirmLabel={t('Got it, send')}
        onClose={() => setConfirming([])}
        onConfirm={() => {
          setConfirming([])
          void deliver()
        }}
      />
    </div>
  )
}
