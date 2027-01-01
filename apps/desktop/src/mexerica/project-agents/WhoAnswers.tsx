// Under the message box: the button that cites an Agent, and who answers what is being written.
import { AtSign } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { MENTION_ATTR } from '../../components/agent/panel/draftMentionSpans'
import { IconButton } from '../../components/ui/icon-button'
import { t } from '../../i18n'
import { SpeakerFace } from '../chat/speaker'

import { citedIn } from './route'

import type { ProjectCast } from './cast'

const EDITOR = '[contenteditable="true"]'

const chipsIn = (box: Element) =>
  [...box.querySelectorAll(`${EDITOR} [${MENTION_ATTR}]`)].map(
    (chip) => chip.getAttribute(MENTION_ATTR) ?? '',
  )

/** Types an @ at the end of the draft, which opens the menu of mentions. */
function typeAt(box: Element) {
  const editor = box.querySelector<HTMLElement>(EDITOR)
  const selection = window.getSelection()

  if (!editor || !selection) return
  editor.focus()
  selection.selectAllChildren(editor)
  selection.collapseToEnd()
  const text = editor.textContent ?? ''

  document.execCommand('insertText', false, text && !/\s$/u.test(text) ? ' @' : '@')
}

export function WhoAnswers({ cast }: { cast: ProjectCast }) {
  const ref = useRef<HTMLSpanElement>(null)
  const [chips, setChips] = useState<string[]>([])
  const boxOf = () => ref.current?.closest('.composer-surface')

  useEffect(() => {
    const box = ref.current?.closest('.composer-surface')

    if (!box) return
    const read = () =>
      setChips((before) => {
        const now = chipsIn(box)

        return now.join() === before.join() ? before : now
      })
    const watch = new MutationObserver(read)

    watch.observe(box, { subtree: true, childList: true, characterData: true })
    read()

    return () => watch.disconnect()
  }, [])

  const { agentIds, own } = citedIn(cast, chips)
  const cited = cast.agents.filter((agent) => agentIds.includes(agent.sessionId))
  const answering = cited.length ? [...(own ? [cast.own] : []), ...cited] : [cast.own]
  const names = new Intl.ListFormat(document.documentElement.lang || undefined, {
    type: 'conjunction',
  }).format(answering.map((agent) => agent.name))
  const [before, after] = t('Who answers: {name}', { name: '\0' }).split('\0')
  const first = answering[0] ?? cast.own

  return (
    <span ref={ref} className="flex min-w-0 flex-1 items-center gap-2 text-[12px] text-secondary">
      <IconButton
        label={t('Cite an Agent')}
        icon={<AtSign aria-hidden />}
        onClick={() => {
          const box = boxOf()

          if (box) typeAt(box)
        }}
      />
      <SpeakerFace
        speaker={{
          id: first.sessionId,
          name: first.name,
          avatar: first.avatar,
          avatarBackground: first.avatarBackground,
        }}
        size={20}
      />
      <span className="min-w-0 truncate" aria-live="polite">
        {before}
        <span className="font-semibold text-main">{names}</span>
        {after}
      </span>
    </span>
  )
}
