import { useQuery } from '@tanstack/react-query'
import {
  BookOpen,
  Bot,
  ChevronRight,
  FolderGit2,
  Globe,
  MessagesSquare,
  Network,
  UserRound,
  UsersRound,
} from 'lucide-react'

import { api } from '../../api'
import { agentSessionsQuery } from '../../components/sidebar/agentSessions'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { isBotRow } from '../../lib/agentAvatarChoices'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'
import { LoadFailed, SectionHeader } from '../../views/settings/shared'
import { DirectorEntry } from '../berga/director/DirectorEntry'
import { BERGA_NAME } from '../berga/name'
import { useBergaEnabled } from '../berga/queries'
import { useOpenBergaChat } from '../berga/shell'
import { botEditorTarget } from '../bot-settings/route'
import { openDriveDocument } from '../drive/open'
import { useDriveEnabled } from '../drive/useDriveEnabled'
import { memoryTabTarget } from '../memory-center/settings-route'
import { useProjectManagementEnabled } from '../projects/queries'

import { ContextEditor } from './ContextEditor'
import { BOTS_SECTION, PROJECTS_SECTION } from './catalog'

import type { InstructionContext } from '../../types/instructions'
import type { SectionContext } from './sections'
import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'

function Scope({
  icon: Icon,
  title,
  detail,
  children,
}: {
  icon: LucideIcon
  title: string
  detail?: string
  children: ReactNode
}) {
  return (
    <section className="flex items-start gap-3 py-3 first:pt-0">
      <Icon aria-hidden className="mt-0.5 size-4 shrink-0 text-secondary" />
      <div className="min-w-0 flex-1">
        <h2 className="text-[14px] font-semibold text-main">{title}</h2>
        {detail && <p className="mt-1 text-[13px] text-secondary">{detail}</p>}
        <div className="mt-2 flex flex-wrap items-center gap-2">{children}</div>
      </div>
    </section>
  )
}

function Go({ label, open }: { label: string; open: () => void }) {
  return (
    <Button size="sm" variant="secondary" className="max-w-full" onClick={open}>
      <span className="truncate">{label}</span>
      <ChevronRight aria-hidden className="size-3.5 shrink-0 text-tertiary rtl:rotate-180" />
    </Button>
  )
}

export function InstructionSettings({
  teamId,
  userId,
  onOpenConversation,
  onClose,
  onSelect,
}: SectionContext & { teamId: string }) {
  const projects = useProjectManagementEnabled(teamId)
  const wiki = useDriveEnabled()
  const berga = useBergaEnabled(teamId)
  const openSession = (id: string) => onOpenConversation?.(id)
  const chat = useOpenBergaChat(teamId, userId, openSession)
  const sessions = useQuery(agentSessionsQuery(teamId), queryClient)
  const bots = sessions.data?.filter(
    (row) => isBotRow(row) && row.isOwner !== false && !row.group && row.kind !== 'channel',
  )
  const context = useQuery(
    {
      queryKey: [...queryKeys.team(teamId), 'instructionContext', userId],
      queryFn: () => api.atlasInstructionContext(teamId),
      gcTime: 0,
      staleTime: 0,
    },
    queryClient,
  )
  const coordinator = context.data?.find((entry) => entry.scope === 'berga')
  const groups = context.data?.filter((entry) => entry.scope === 'group')
  const reload = () => context.refetch()
  const editor = (entry: InstructionContext) => (
    <ContextEditor key={entry.sessionId} item={entry} teamId={teamId} reload={reload} />
  )

  return (
    <div>
      <SectionHeader
        title={t('Instructions')}
        description={t('Choose where a rule applies. Access and approvals stay the same.')}
      />
      {context.isPending && <p className="text-[13px] text-tertiary">{t('Loading…')}</p>}
      {context.isError && (
        <LoadFailed message={t('Couldn’t load instructions.')} onRetry={() => void reload()} />
      )}
      <div className="divide-y divide-line-control">
        <Scope
          icon={Globe}
          title={t('Global rules')}
          detail={t(
            'Bots check which tools and accounts are available, protect private information and ask for required approvals.',
          )}
        >
          <span className="text-xs text-tertiary">{t('Read only')}</span>
        </Scope>
        <Scope
          icon={UserRound}
          title={t('Personal')}
          detail={t(
            'Use your profile for facts about you and personal instructions for how Bots should help you in this team.',
          )}
        >
          <Go label={t('Profile')} open={() => onSelect('account.profile')} />
          <Go
            label={t('Personal instructions')}
            open={() => onSelect(memoryTabTarget('personal-instructions'))}
          />
          <Go label={t('Memories')} open={() => onSelect(memoryTabTarget('personal'))} />
        </Scope>
        {berga && (
          <Scope
            icon={Network}
            title={BERGA_NAME}
            detail={t('Your preferences for how Berga coordinates your Bots.')}
          >
            {coordinator && editor(coordinator)}
            {onOpenConversation && (
              <Button
                size="xs"
                variant="secondary"
                disabled={chat.pending}
                onClick={() => void chat.open()}
              >
                {t('Open chat')}
              </Button>
            )}
            <DirectorEntry teamId={teamId} onOpenSession={openSession} />
          </Scope>
        )}
        <Scope
          icon={Bot}
          title={t('Your Bots')}
          detail={t('Pick a Bot to change its name, instructions, memory, connections and tools.')}
        >
          {bots?.map((bot) => (
            <Go
              key={bot.sessionId}
              label={bot.title || t('Bot|deviceApps')}
              open={() => onSelect(botEditorTarget(bot.sessionId, 'instructions'))}
            />
          ))}
          {!bots?.length && <Go label={t('Bot settings')} open={() => onSelect(BOTS_SECTION)} />}
        </Scope>
        {!!groups?.length && (
          <Scope
            icon={MessagesSquare}
            title={t('Group chats')}
            detail={t('Shared with the members and Bots in this group only.')}
          >
            {groups.map(editor)}
          </Scope>
        )}
        <Scope icon={UsersRound} title={t('Team')} detail={t('Shared with everyone in the team')}>
          <Go
            label={t('Team instructions')}
            open={() => onSelect(memoryTabTarget('team-instructions'))}
          />
          <Go label={t('Team shared memory')} open={() => onSelect(memoryTabTarget('team'))} />
          <Go label={t('Notebooks')} open={() => onSelect(memoryTabTarget('notebooks'))} />
          <Go label={t('Skills')} open={() => onSelect('workspace.skills')} />
        </Scope>
        {wiki && (
          <Scope
            icon={BookOpen}
            title={t('Team Wiki')}
            detail={t('Published pages your team can use as a reference.')}
          >
            <Go
              label={t('Open')}
              open={() => {
                onClose?.()
                openDriveDocument(teamId, '', true)
              }}
            />
          </Scope>
        )}
        {projects && (
          <Scope
            icon={FolderGit2}
            title={t('Projects')}
            detail={t('Manage each project’s repositories, rules and who sees it.')}
          >
            <Go label={t('Project instructions')} open={() => onSelect(PROJECTS_SECTION)} />
          </Scope>
        )}
      </div>
    </div>
  )
}
