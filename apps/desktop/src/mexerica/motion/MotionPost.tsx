import { Clapperboard } from 'lucide-react'
import { createContext, useContext } from 'react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import { launchDraft } from './launch'
import { readProduction } from './production'
import { readProposal } from './script'

import type { AgentPersistedMessage } from '../../api'

export const MotionChat = createContext<{ bot: string; review: (id: string) => void } | undefined>(
  undefined,
)

// Keep the original message intact for the transcript and copy actions.
export function useMotionPost(message: AgentPersistedMessage, text: string) {
  const studio = useContext(MotionChat)
  const draft = studio && message.metadata?.sender?.type === 'user' && launchDraft(text)

  if (draft)
    return {
      text: [draft.command, draft.description].filter(Boolean).join(' '),
      offer: (
        <details className="mt-1 max-w-full text-xs">
          <summary className="cursor-pointer">
            {t('Project')} · {draft.plan.estilo === 'samba' ? 'SAMBA' : draft.plan.evento?.nome} ·{' '}
            {draft.plan.formato}
          </summary>
          <p className="mt-2 break-all">{draft.header}</p>
        </details>
      ),
    }
  const item = studio && readProposal(message, studio.bot, text)

  const cut = studio && readProduction(message, studio.bot, text)

  if (cut)
    return {
      text: text.replace(cut.block, '\n').trim() || cut.plan.objetivo,
      offer: (
        <div className="mt-2 space-y-2 pb-1">
          <p className="text-xs font-medium text-secondary">
            {cut.plan.cenas.length} · {t('Scenes')} · {cut.plan.segundos} s
          </p>
          <p dir="auto" className="break-words text-[13px]">
            {cut.plan.direcao}
          </p>
          <Button variant="secondary" size="sm" onClick={() => studio.review(message.id)}>
            <Clapperboard size={15} />
            {t('Video studio')}
          </Button>
        </div>
      ),
    }
  if (!item) return { text }
  const { plan, block } = item

  return {
    text: text.replace(block, '\n').trim() || t('A new script is ready to review.'),
    offer: (
      <div className="mt-2 space-y-1 pb-1">
        <p className="text-xs font-medium text-secondary" dir="auto">
          {plan.marca} · {plan.versao} · {plan.segundos} s
        </p>
        <p className="text-[13px]" dir="auto">
          {plan.titulo}
          <br />
          {plan.destaque}
          <br />
          {plan.final}
        </p>
        <Button size="sm" variant="secondary" onClick={() => studio.review(message.id)}>
          <Clapperboard size={15} />
          {t('Video studio')}
        </Button>
      </div>
    ),
  }
}
