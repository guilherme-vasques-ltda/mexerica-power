// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import React from 'react'

import { chatMessages } from './chatData'

const { useChannelPluginPlans } = await import('../../src/mexerica/plugins/chatPlanRows')

function Bubble({ message }: { message: (typeof chatMessages)[number] }) {
  return (
    <p
      className={
        message.mine
          ? 'ml-auto max-w-xl rounded-2xl bg-orange-500/10 p-4'
          : 'mr-auto max-w-xl rounded-2xl bg-surface-sheet p-4'
      }
    >
      {message.text}
    </p>
  )
}

export function ChatDemo() {
  const plans = useChannelPluginPlans(
    { teamId: 'demo', sessionId: 'private', botId: 'bento', visible: true, responseRevision: '' },
    true,
  )
  const rows = [
    ...chatMessages.map((message) => ({
      at: Date.parse(message.at),
      key: message.id,
      node: <Bubble message={message} />,
    })),
    ...plans.rows,
  ].sort((a, b) => a.at - b.at)

  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-3 p-8">
      {rows.map((row) => (
        <React.Fragment key={row.key}>{row.node}</React.Fragment>
      ))}
      {plans.pinned}
      <div className="rounded-2xl border border-border p-4 text-secondary">
        Enviar mensagem para Bento
      </div>
    </main>
  )
}
