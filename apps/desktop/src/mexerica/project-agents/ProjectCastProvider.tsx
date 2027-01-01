import { useMemo } from 'react'

import { t } from '../../i18n'

import { ProjectCastContext } from './cast'
import { useCitedAnswers, useProjectAgents } from './queries'

import type { ProjectBot } from '../../../shared/mexerica/project-home'
import type { ReactNode } from 'react'

/** Gives the chat of the project's own Agent the others it can cite. */
export function ProjectCastProvider({
  teamId,
  projectId,
  bot,
  onOpenConversation,
  children,
}: {
  teamId: string
  projectId: string
  bot: ProjectBot | undefined
  onOpenConversation: (sessionId: string) => void
  children: ReactNode
}) {
  const { enabled, agents } = useProjectAgents(teamId, projectId)
  const { items, cite } = useCitedAnswers(teamId, projectId, enabled)
  const cast = useMemo(
    () =>
      enabled && bot
        ? {
            own: {
              sessionId: bot.sessionId,
              name: bot.name || t('Bot of the project'),
              avatar: bot.avatar,
              avatarBackground: bot.avatarBackground,
              added: false,
            },
            agents,
            answers: items,
            cite,
            open: onOpenConversation,
          }
        : null,
    [enabled, bot, agents, items, cite, onOpenConversation],
  )

  return <ProjectCastContext value={cast}>{children}</ProjectCastContext>
}
