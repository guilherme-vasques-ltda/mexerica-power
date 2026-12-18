import { Switch } from '../../components/ui/Switch'
import { t } from '../../i18n'

import { OfficialMcpLogo } from './logos/OfficialMcpLogo'
import { useOfficialMcp, useOfficialMcpBot } from './use-official-mcp'

/**
 * In a Bot's details, its owner allows or stops the Bot on each official connection of theirs.
 * Nothing shows on a server without them, nor before a connection exists.
 */
export function BotOfficialMcpAccess({ teamId, botId }: { teamId: string; botId: string }) {
  const providers = useOfficialMcp(teamId) ?? []
  const save = useOfficialMcpBot(teamId)
  const connected = providers.filter(({ connection }) => connection?.status === 'active')

  if (connected.length === 0) return null

  return (
    <div className="space-y-2 px-3 py-2 text-xs">
      <div>
        <p className="font-medium text-main">{t('Official connectors')}</p>
        <p className="text-secondary">{t('Choose which of your connections this Bot may read.')}</p>
      </div>
      {connected.map((provider) => {
        const allowed = provider.connection?.botIds.includes(botId) === true

        return (
          <div key={provider.id} className="flex items-center gap-2 text-main">
            <OfficialMcpLogo id={provider.id} size={16} />
            <span className="min-w-0 flex-1 truncate">{provider.name}</span>
            <Switch
              checked={allowed}
              disabled={save.isPending}
              label={t('Allow this Bot to use {name}', { name: provider.name })}
              onChange={(next) => save.mutate({ provider, botId, allowed: next })}
            />
          </div>
        )
      })}
    </div>
  )
}
