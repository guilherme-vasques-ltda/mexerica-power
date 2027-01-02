import { Tabs } from '@base-ui/react/tabs'
import { useQuery } from '@tanstack/react-query'
import { Bot, ChevronDown, MessagesSquare, ShieldCheck } from 'lucide-react'
import { useState } from 'react'

import { api } from '../../api'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'
import { LoadFailed } from '../../views/settings/shared'
import { DirectorEntry } from '../berga/director/DirectorEntry'
import { BERGA_NAME } from '../berga/name'
import { useBergaEnabled } from '../berga/queries'
import { useOpenBergaChat } from '../berga/shell'
import { MexeriquinhaImage } from '../MexeriquinhaImage'

import { ContextEditor } from './ContextEditor'

import type { InstructionContext } from '../../types/instructions'
import type { ReactNode } from 'react'

const tab =
  '-mb-px flex min-h-10 items-center gap-2 border-b-2 border-transparent text-[13px] font-medium text-secondary outline-none hover:text-main aria-selected:border-action-primary aria-selected:text-main focus-visible:ring-1 focus-visible:ring-line-focus'

export function BotDirectory({
  teamId,
  userId,
  onOpenConversation,
  children,
}: {
  teamId: string
  userId: string
  onOpenConversation?: (id: string) => void
  children: ReactNode
}) {
  const berga = useBergaEnabled(teamId)
  const openSession = (id: string) => onOpenConversation?.(id)
  const chat = useOpenBergaChat(teamId, userId, openSession)
  const [rules, setRules] = useState(false)
  const context = useQuery(
    {
      queryKey: [...queryKeys.team(teamId), 'instructionContext', userId],
      queryFn: () => api.atlasInstructionContext(teamId),
      enabled: Boolean(userId),
      gcTime: 0,
      staleTime: 0,
    },
    queryClient,
  )
  const coordinator = context.data?.find((entry) => entry.scope === 'berga')
  const groups = context.data?.filter((entry) => entry.scope === 'group') ?? []
  const reload = () => context.refetch()
  const editor = (entry: InstructionContext) => (
    <ContextEditor key={entry.sessionId} item={entry} teamId={teamId} reload={reload} />
  )

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-[20px] font-semibold text-main">{t('Bot settings')}</h1>
        <Button size="sm" variant="ghost" aria-expanded={rules} onClick={() => setRules(!rules)}>
          <ShieldCheck aria-hidden className="size-4 text-status-success" />
          {t('Global rules')}
        </Button>
      </div>
      {rules && (
        <div className="mt-3 rounded-xl bg-surface-sunken p-3 text-[13px] text-secondary">
          <span className="font-medium text-main">{t('Read only')}</span>
          <p className="mt-1">
            {t(
              'Bots check which tools and accounts are available, protect private information and ask for required approvals.',
            )}
          </p>
        </div>
      )}
      {context.isError && (
        <LoadFailed message={t('Couldn’t load instructions.')} onRetry={() => void reload()} />
      )}
      <Tabs.Root defaultValue="bots" className="mt-3">
        <Tabs.List
          aria-label={t('Bot settings')}
          className="flex flex-wrap gap-x-6 border-b border-line-control"
        >
          <Tabs.Tab
            value="bots"
            className={tab}
            title={t('Pick a Bot to change its name, instructions, memory, connections and tools.')}
          >
            <Bot aria-hidden className="size-4" />
            {t('Your Bots')}
          </Tabs.Tab>
          {groups.length > 0 && (
            <Tabs.Tab value="groups" className={tab}>
              <MessagesSquare aria-hidden className="size-4" />
              {t('Channels')}
            </Tabs.Tab>
          )}
        </Tabs.List>
        <Tabs.Panel value="bots" keepMounted className="pt-4">
          {berga && (
            <details className="group mb-2 rounded-2xl border border-action-primary/20 bg-action-primary/[0.06]">
              <summary className="flex cursor-pointer list-none items-center gap-3 rounded-2xl px-3 py-3 outline-none focus-visible:ring-1 focus-visible:ring-line-focus [&::-webkit-details-marker]:hidden">
                <MexeriquinhaImage
                  art="berga"
                  state="livre"
                  size={60}
                  blinkOnHover
                  className="size-[60px] shrink-0 object-contain"
                />
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-2 text-[15px] font-semibold text-main">
                    {BERGA_NAME}
                    <span className="rounded-md bg-action-primary/10 px-1.5 py-0.5 text-[11px] font-medium text-action-primary">
                      {t('CEO')}
                    </span>
                  </span>
                  <span className="mt-1 block text-[13px] text-secondary">
                    {t('Your preferences for how Berga coordinates your Bots.')}
                  </span>
                </span>
                <ChevronDown
                  aria-hidden
                  className="size-4 shrink-0 text-secondary group-open:rotate-180"
                />
              </summary>
              <div className="space-y-3 px-3 pb-3">
                {coordinator && editor(coordinator)}
                <div className="flex flex-wrap gap-2">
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
                </div>
              </div>
            </details>
          )}
          {children}
        </Tabs.Panel>
        {groups.length > 0 && (
          <Tabs.Panel value="groups" keepMounted className="space-y-3 pt-4">
            <p className="text-[13px] text-secondary">
              {t('Shared with the members and Bots in this channel only.')}
            </p>
            {groups.map(editor)}
          </Tabs.Panel>
        )}
      </Tabs.Root>
    </div>
  )
}
