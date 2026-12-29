import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import { api } from '../../api'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { useTeamRole } from '../../hooks/useTeamRole'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { mcpServersQuery } from '../../lib/query/mcp-servers'
import { McpServerEditorDialog } from '../../views/connector-info/McpServerEditorDialog'
import { AdminOnlyHint } from '../../views/settings/shared'
import { PocketActions } from '../pocket/Pocket'
import { PocketCard } from '../pocket/PocketCard'
import { PocketLine } from '../pocket/PocketLine'

import { finished, useCardBots } from './access'
import { ChatConnectAccess } from './ChatConnectAccess'
import { isMcpConnectionOf } from './contract'
import { enableAndAnswer } from './finish'
import { McpOwnerLogin } from './McpOwnerLogin'
import { ownerLoginEnabled } from './owner-card'

import type { Origin, OwnerChannel } from './owner-card'
import type { TeamMcpServer } from '../../types/mcp-servers'
import type { ConnectionEffect } from '../connection-policy-contract'

/** The server as Bot permissions name it, and whether its actions are classified. */
type Chosen = { server: TeamMcpServer; key: string; unclassified: boolean }

/**
 * The card's own-MCP-server step: an administrator adds the server in the same dialog as Settings,
 * whose header values go straight to the team's encrypted store and are never shown again, or picks
 * one the team has; then chooses the Bots that use it. A server whose actions are not classified is
 * enabled only with the person's explicit consent to all of them. Nothing typed here becomes a chat
 * message; the server adds it to the selection of each Bot it enabled.
 */
export function ChatConnectMcpCard({
  teamId,
  requestId,
  question,
  ownerLogin,
}: {
  teamId: string
  requestId: string
  question: string
  ownerLogin?: { origin: Origin; channel: OwnerChannel }
}) {
  const role = useTeamRole(teamId)
  const isAdmin = role === 'ADMINISTRATOR'
  const listing = useQuery({ ...mcpServersQuery(teamId), enabled: isAdmin }, queryClient)
  const { sessionId, bots, thisBot } = useCardBots(teamId)
  const [editing, setEditing] = useState(false)
  const [chosen, setChosen] = useState<Chosen | null>(null)
  const [blocked, setBlocked] = useState(false)
  const [botChoice, setBotChoice] = useState<string[] | null>(null)
  const [effects, setEffects] = useState<ConnectionEffect[]>(['read'])
  const [allActions, setAllActions] = useState(false)
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState<{ bots: number; forThisBot: boolean } | null>(null)
  const botIds = botChoice ?? (thisBot ? [thisBot] : [])

  const choose = async (server: TeamMcpServer) => {
    setBlocked(false)
    setEffects(['read'])
    setAllActions(false)
    const reader = thisBot ?? bots[0]?.id

    // Only a Bot's permissions name the server as the answer must: without one, it is not offered.
    if (!reader) {
      setBlocked(true)

      return
    }
    try {
      const entry = (await api.atlasConnectionPolicies(teamId, reader))?.connections.find((row) =>
        isMcpConnectionOf(server.id, row.connection),
      )

      if (entry)
        setChosen({
          server,
          key: entry.connection,
          unclassified: entry.applicableEffects.length === 0,
        })
      else setBlocked(true)
    } catch (err) {
      toast.apiError(t('Could not finish connecting'), err)
    }
  }
  const submit = async () => {
    if (!chosen) return
    setBusy(true)
    try {
      setDone(
        finished(
          await enableAndAnswer({
            teamId,
            sessionId,
            requestId,
            key: chosen.key,
            botIds,
            effects,
            allActions: chosen.unclassified && allActions,
          }),
        ),
      )
    } catch (err) {
      toast.apiError(t('Could not finish connecting'), err)
    } finally {
      setBusy(false)
    }
  }

  if (done)
    return (
      <PocketLine end={done.forThisBot ? 'done' : 'refused'}>
        {chosen && <>{chosen.server.name} · </>}
        {done.forThisBot
          ? t('Selection saved. Access to the MCP server has not been verified yet.')
          : t('This Bot cannot use what you chose.')}
      </PocketLine>
    )

  return (
    <PocketCard
      title={<h3>{question}</h3>}
      why={
        chosen ? (
          <>
            {chosen.server.name}
            <span className="block break-all">{chosen.server.url}</span>
          </>
        ) : (
          t('Your own MCP server')
        )
      }
    >
      {chosen ? (
        <div className="flex flex-col gap-3">
          <ChatConnectAccess
            bots={bots}
            thisBot={thisBot}
            botIds={botIds}
            onBots={setBotChoice}
            effects={effects}
            onEffects={setEffects}
            allActions={
              chosen.unclassified ? { checked: allActions, onChange: setAllActions } : undefined
            }
            busy={busy}
            onBack={() => setChosen(null)}
            onDone={() => void submit()}
          />
        </div>
      ) : role !== undefined && !isAdmin ? (
        <div className="flex flex-col gap-2">
          <p className="text-[13px] text-secondary">
            {t('A team administrator adds MCP servers in Connectors.')}
          </p>
          <AdminOnlyHint teamId={teamId} />
        </div>
      ) : (
        <>
          {ownerLoginEnabled &&
            ownerLogin &&
            isAdmin &&
            thisBot &&
            thisBot === sessionId &&
            ownerLogin.origin.teamId === teamId &&
            ownerLogin.origin.requestId === requestId &&
            ownerLogin.origin.botId === thisBot &&
            ownerLogin.origin.sessionId === sessionId && (
              <McpOwnerLogin
                key={JSON.stringify(ownerLogin.origin)}
                {...ownerLogin}
                bot={bots.find((bot) => bot.id === thisBot)?.title ?? t('This Bot')}
              />
            )}
          {blocked && (
            <p className="text-[13px] text-secondary">
              {t('This server cannot be enabled for Bots from the chat.')}
            </p>
          )}
          <PocketActions>
            {(listing.data ?? []).map((row) => (
              <Button key={row.id} variant="secondary" size="sm" onClick={() => void choose(row)}>
                {t('Use {name}', { name: row.name })}
              </Button>
            ))}
            <Button size="sm" disabled={!isAdmin} onClick={() => setEditing(true)}>
              {t('Add an MCP server')}
            </Button>
          </PocketActions>
        </>
      )}
      <McpServerEditorDialog
        teamId={teamId}
        target={editing ? 'new' : null}
        onClose={() => setEditing(false)}
        onCreated={(server) => void choose(server)}
      />
    </PocketCard>
  )
}
