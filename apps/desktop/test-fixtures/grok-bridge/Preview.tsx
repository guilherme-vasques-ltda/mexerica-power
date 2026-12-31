import { useState } from 'react'

import { AgentConnectDialog } from '../../src/mexerica/bot-bridge/AgentConnectDialog'
import { ExternalBotContext } from '../../src/mexerica/bot-bridge/ExternalBotContext'
import { ExternalBotHint } from '../../src/mexerica/bot-bridge/ExternalBotHint'
import { ExternalBotPage } from '../../src/mexerica/bot-bridge/ExternalBotPage'

import type { BridgeLink } from '../../shared/mexerica/bot-bridge'
import type { AgentPersistedMessage } from '../../src/api/agent-types'

export function Preview({
  channel,
  link,
  state,
  messages,
}: {
  channel: string
  link: BridgeLink
  state: string
  messages: AgentPersistedMessage[]
}) {
  const dialog = /^(capy-key|capy-refused|capy-pick|devin-key)$/u.test(state)
  const [page, setPage] = useState(
    !dialog &&
      ![
        'waiting',
        'rung',
        'missed-chat',
        'capy-chat',
        'capy-stopped-chat',
        'muse-chat',
        'dots-chat',
      ].includes(state),
  )
  const agent =
    link.providerId === 'capy' || link.providerId === 'muse' || link.providerId === 'dots'

  return (
    <div className="fixed inset-0 flex bg-appBg text-main">
      <main className="m-2 flex flex-1 flex-col overflow-hidden rounded-2xl border border-main bg-main">
        <div className="flex h-11 flex-shrink-0 items-center gap-2 border-b border-line-subtle pl-4 pr-3 text-[13px] font-medium text-main">
          <span>{agent ? link.name : 'Grok'}</span>
          <ExternalBotContext channel={channel} bots={[link]} onOpen={() => setPage(true)} />
        </div>
        {page ? (
          <ExternalBotPage
            teamId={'a'.repeat(24)}
            channel={channel}
            title={agent ? link.name : 'Grok'}
            bots={[link]}
            refresh={() => Promise.resolve()}
            messages={messages}
            onClose={() => setPage(false)}
          />
        ) : (
          <div className="flex flex-1 flex-col justify-end gap-3 p-8 text-[14px]">
            <p className="user-message-bubble self-end rounded-2xl rounded-tr-md px-3.5 py-2">
              {link.providerId === 'muse' || link.providerId === 'dots'
                ? 'Três ideias de post para o lançamento?'
                : agent
                  ? 'Como está o PR da campainha do Grok?'
                  : 'Resume as notícias de hoje sobre energia solar?'}
            </p>
            <div className="rounded-2xl border border-line-control bg-surface-raised p-3 text-tertiary">
              …
            </div>
            <ExternalBotHint bots={[link]} channel={channel} />
          </div>
        )}
      </main>
      {dialog && (
        <AgentConnectDialog
          teamId={'a'.repeat(24)}
          provider={state === 'devin-key' ? 'devin' : 'capy'}
          onClose={() => undefined}
          onCreated={() => undefined}
        />
      )}
    </div>
  )
}
