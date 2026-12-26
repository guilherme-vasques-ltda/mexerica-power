import { useRef, useState } from 'react'

import { openInApp } from '../../app/workspace/openInApp'
import { openChatWithBot } from '../../components/channels/botChannel'
import { seedChannelComposer } from '../../components/channels/channelSeed'
import { setSidebarMode } from '../../components/sidebar/sidebarModeStore'
import { Button } from '../../components/ui/button'
import { AppSelect } from '../../components/ui/select'
import { toast } from '../../components/ui/toast'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { t } from '../../i18n'
import { emptyNavigation, pageLocationForNavigation } from '../../lib/appRoutes'
import { privateDestination } from '../chat/private-bot'

import { projectName } from './names'
import { currentAccess } from './use-todoist'

import type { TodoistAccount, TodoistProject } from '../../../shared/mexerica/todoist'
import type { OwnBot } from '../connector-accounts/types'

// Keep the same labels in the grant list and the picker, even when just one namesake is allowed.
export function projectChoices(projects: TodoistProject[]) {
  const names = new Map(projects.map((row) => [row.id, projectName(row)]))
  const seen = new Set<string>()
  const duplicates = new Set<string>()

  for (const name of names.values()) {
    if (seen.has(name)) duplicates.add(name)
    seen.add(name)
  }

  return projects.map((row) => {
    const name = projectName(row)
    const parent = row.parentId && names.get(row.parentId)
    const label = duplicates.has(name) ? `${name} · ${row.id}` : name

    return { value: row.id, label: parent ? `${parent} / ${label}` : label }
  })
}

const reads = (account: TodoistAccount, id: string) =>
  account.bots.some((grant) => grant.botId === id && grant.effects.includes('read'))

const permitted = (account: TodoistAccount, id: string) =>
  account.allProjects || account.projectIds.includes(id)

type Props = {
  teamId: string
  bots: OwnBot[]
  account: TodoistAccount
  projects: ReturnType<typeof projectChoices>
  saving: boolean
}

export function OpenTasks({ teamId, bots, account, projects, saving }: Props) {
  const user = useCurrentUser()
  const [bot, chooseBot] = useState('')
  const [project, chooseProject] = useState('')
  const [busy, setBusy] = useState(false)
  const panel = useRef<HTMLDivElement>(null)
  const readers = bots.filter((row) => reads(account, row.sessionId))
  const allowed = projects.filter((row) => permitted(account, row.value))
  const botId =
    readers.length === 1
      ? readers[0]?.sessionId
      : readers.find((row) => row.sessionId === bot)?.sessionId
  const projectId =
    allowed.length === 1 ? allowed[0]?.value : allowed.find((row) => row.value === project)?.value

  if (!user || !readers.length || (!account.allProjects && !account.projectIds.length)) return null
  if (!allowed.length)
    return (
      <p role="status" className="text-[12.5px] text-secondary">
        {projects.length ? t('This project is no longer available.') : t('No projects found')}
      </p>
    )

  async function prepare() {
    if (!user || !botId || !projectId || busy || saving) return
    const node = panel.current

    setBusy(true)
    try {
      const current = await currentAccess(teamId)

      if (!node?.isConnected) return
      if (
        !current ||
        current.account.email !== account.email ||
        !reads(current.account, botId) ||
        !permitted(current.account, projectId) ||
        !current.projects.some((row) => row.id === projectId)
      ) {
        toast.error(
          t('That Project or Bot is no longer available. Check again and choose another.'),
        )

        return
      }
      const chat = await openChatWithBot(teamId, botId)
      const destination = await privateDestination(teamId, user.id, chat)

      if (!node.isConnected) return
      if (destination !== botId) {
        toast.error(t('You can’t open this chat'))

        return
      }
      const prompt = t(
        'Show open tasks only in Todoist project {project}. Tell me if there is another page.',
        { project: projectId },
      )

      seedChannelComposer(chat, prompt, { append: true })
      setSidebarMode(teamId, 0)
      openInApp(
        pageLocationForNavigation(
          emptyNavigation({ kind: 'team', teamId }, 'team.agent', { agentSessionId: chat }),
        ).href,
      )
    } catch (error) {
      if (node?.isConnected)
        toast.apiError(t('You can’t open this chat'), error, {
          fallback: t('Check your connection and try again.'),
        })
    } finally {
      if (node?.isConnected) setBusy(false)
    }
  }

  return (
    <div ref={panel} className="space-y-2 pt-2">
      <div className="flex flex-wrap items-center gap-2 text-[13px] text-main">
        <AppSelect
          ariaLabel={t('Choose a Bot')}
          placeholder={t('Choose a Bot')}
          value={botId ?? ''}
          disabled={busy || readers.length === 1}
          onValueChange={chooseBot}
          size="sm"
          options={readers.map((row) => ({
            value: row.sessionId,
            label: readers.some((other) => other !== row && other.title === row.title)
              ? `${row.title} · ${row.sessionId}`
              : row.title,
          }))}
        />
        <AppSelect
          ariaLabel={t('Todoist project')}
          placeholder={t('Choose a project')}
          value={projectId ?? ''}
          disabled={busy || allowed.length === 1}
          onValueChange={chooseProject}
          size="sm"
          options={allowed}
        />
        <Button
          type="button"
          size="sm"
          variant="secondary"
          disabled={!botId || !projectId || busy || saving}
          onClick={() => void prepare()}
        >
          {t('View open tasks')}
        </Button>
      </div>
      <p className="text-[12.5px] text-secondary">
        {t('Review the request in your private chat. Sending it may use your quota.')}
      </p>
    </div>
  )
}
