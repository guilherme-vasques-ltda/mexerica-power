import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import { api } from '../../api'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { useTeamRole } from '../../hooks/useTeamRole'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'
import { mcpServersQuery } from '../../lib/query/mcp-servers'
import { McpServerEditorDialog } from '../../views/settings/McpServerEditorDialog'
import { AdminOnlyHint } from '../../views/settings/shared'

import { finished, useCardBots } from './access'
import { ChatConnectAccess, ConnectedLine } from './ChatConnectAccess'
import { mcpConnectionKey } from './contract'
import { enableAndAnswer } from './finish'

import type { McpServerInput, TeamMcpServer } from '../../types/mcp-servers'
import type { ConnectionEffect } from '../connection-policy-contract'

/**
 * The card's own-MCP-server step: an administrator adds the server in the same dialog as Settings,
 * whose header values go straight to the team's encrypted store and are never shown again, or picks
 * one the team has; then chooses the Bots that use it. Nothing typed here becomes a chat message.
 */
export function ChatConnectMcpCard({
  teamId,
  requestId,
  question,
  onBack,
}: {
  teamId: string
  requestId: string
  question: string
  onBack?: () => void
}) {
  const role = useTeamRole(teamId)
  const isAdmin = role === 'ADMINISTRATOR'
  const listing = useQuery({ ...mcpServersQuery(teamId), enabled: isAdmin }, queryClient)
  const { sessionId, bots, thisBot } = useCardBots(teamId)
  const [editing, setEditing] = useState(false)
  const [server, setServer] = useState<TeamMcpServer | null>(null)
  const [chosen, setChosen] = useState<string[] | null>(null)
  const [effects, setEffects] = useState<ConnectionEffect[]>(['read', 'create', 'edit'])
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState<{ bots: number; forThisBot: boolean } | null>(null)
  const botIds = chosen ?? (thisBot ? [thisBot] : [])

  const add = async (input: McpServerInput) => {
    const created = await api.atlasCreateMcpServer(teamId, input)

    void queryClient.invalidateQueries({ queryKey: queryKeys.mcpServers(teamId) })
    setServer(created)
  }
  const submit = async () => {
    if (!server) return
    setBusy(true)
    try {
      setDone(
        finished(
          await enableAndAnswer({
            teamId,
            sessionId,
            requestId,
            key: mcpConnectionKey(server.id),
            botIds,
            effects,
          }),
        ),
      )
    } catch (err) {
      toast.apiError(t('Could not finish connecting'), err)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex flex-col gap-3 rounded-[14px] border border-line-control bg-surface-raised px-4 pb-3 pt-3.5 shadow-[0_1px_2px_rgba(0,0,0,0.04)]">
      <div>
        <h3 className="text-[16px] font-semibold leading-[23px] tracking-[-0.01em] text-main">
          {question}
        </h3>
        <p className="text-[12.5px] text-secondary">
          {server ? server.name : t('Your own MCP server')}
        </p>
      </div>
      {done ? (
        <ConnectedLine done={done} />
      ) : server ? (
        <ChatConnectAccess
          bots={bots}
          thisBot={thisBot}
          botIds={botIds}
          onBots={setChosen}
          effects={effects}
          onEffects={setEffects}
          busy={busy}
          onBack={() => setServer(null)}
          onDone={() => void submit()}
        />
      ) : role !== undefined && !isAdmin ? (
        <div className="flex flex-col gap-2">
          <p className="text-[13px] text-secondary">
            {t('A team administrator adds MCP servers in Settings.')}
          </p>
          <AdminOnlyHint teamId={teamId} />
          {onBack && (
            <div className="flex justify-end">
              <Button variant="secondary" size="sm" onClick={onBack}>
                {t('Back')}
              </Button>
            </div>
          )}
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          {(listing.data ?? []).map((row) => (
            <Button key={row.id} variant="secondary" size="sm" onClick={() => setServer(row)}>
              {t('Use {name}', { name: row.name })}
            </Button>
          ))}
          <Button size="sm" disabled={!isAdmin} onClick={() => setEditing(true)}>
            {t('Add an MCP server')}
          </Button>
          {onBack && (
            <Button variant="secondary" size="sm" onClick={onBack}>
              {t('Back')}
            </Button>
          )}
        </div>
      )}
      <McpServerEditorDialog
        target={editing ? 'new' : null}
        onClose={() => setEditing(false)}
        onSubmit={add}
      />
    </div>
  )
}
