import { Clapperboard } from 'lucide-react'
import { createContext, useContext } from 'react'

import { MessageResponse } from '../../components/agent/MessageResponse'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { useCodeFences } from '../code-detect/preference'

import { launchDraft } from './launch'
import { readProduction } from './production'
import { productionDraft } from './productionDraft'
import { readProposal } from './script'

import type { AgentPersistedMessage } from '../../api'

export const MotionChat = createContext<{ bot: string; review: (id: string) => void } | undefined>(
  undefined,
)

function RequestDetails({ summary, header }: { summary: string; header: string }) {
  const withCodeFences = useCodeFences()

  return (
    <details className="mt-1 max-w-full text-xs">
      <summary className="cursor-pointer">{summary}</summary>
      <MessageResponse className="mt-2">{withCodeFences(header)}</MessageResponse>
    </details>
  )
}

// Keep the original message intact for the transcript and copy actions.
export function useMotionPost(message: AgentPersistedMessage, text: string) {
  const studio = useContext(MotionChat)
  const mine = studio && message.metadata?.sender?.type === 'user'
  const draft = mine && launchDraft(text)

  if (draft)
    return {
      text: [draft.command, draft.description].filter(Boolean).join(' '),
      offer: (
        <RequestDetails
          summary={`${t('Project')} · ${(draft.plan.estilo === 'samba' ? 'SAMBA' : draft.plan.evento?.nome) ?? ''} · ${draft.plan.formato}`}
          header={draft.header}
        />
      ),
    }
  const request = mine && productionDraft(text)

  if (request)
    return {
      text: [
        request.command === 'editar'
          ? t('Edit the scene {name}', { name: request.scene })
          : `/${request.command}`,
        request.description,
      ]
        .filter(Boolean)
        .join('\n\n'),
      offer: (
        <RequestDetails
          summary={[t('Project'), request.plan.marca?.nome, request.plan.formato]
            .filter(Boolean)
            .join(' · ')}
          header={request.header}
        />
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
