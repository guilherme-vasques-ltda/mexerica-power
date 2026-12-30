// Copyright Guilherme Vasques Ltda. See NOTICE.
import { useState } from 'react'

import { QueuedStrip } from '../../src/components/agent/panel/QueuedStrip'
import { ComputerWaitRecoveryCards } from '../../src/mexerica/computer-wait/ComputerWaitRecovery'

import { EXPIRED_MESSAGE, FIXTURE_SESSION, FIXTURE_TEAM, openedAt } from './mock-api'

import type { Scenario } from './address'
import type { QueuedMessage } from '../../src/components/agent/panel/model'

const FIRST = { id: 'fixture-1', text: EXPIRED_MESSAGE, filePaths: ['estoque.csv'] }
const SECOND = {
  id: 'fixture-2',
  text: 'Separe os produtos sem preço em outra planilha.',
  filePaths: [],
}
const COMPUTER = 'Computador da Loja'

function initialQueue(scenario: Scenario): QueuedMessage[] {
  if (scenario === 'queue-error') {
    return [{ ...FIRST, failed: 'O computador perdeu a conexão.' }]
  }
  if (scenario === 'queue-offline') {
    return [{ ...FIRST, offlineSince: new Date(openedAt).toISOString() }]
  }

  return [FIRST, SECOND]
}

function QueuedMessages({ scenario }: { scenario: Scenario }) {
  const [items, setItems] = useState(() => initialQueue(scenario))
  const remove = (id: string) => setItems((current) => current.filter((item) => item.id !== id))
  const update = (id: string, changes: Partial<QueuedMessage>) =>
    setItems((current) => current.map((item) => (item.id === id ? { ...item, ...changes } : item)))

  function moveUp(id: string) {
    setItems((current) => {
      const index = current.findIndex((item) => item.id === id)

      if (index <= 0) return current

      const next = [...current]
      const above = next[index - 1]!

      next[index - 1] = next[index]!
      next[index] = above

      return next
    })
  }

  if (items.length === 0)
    return (
      <p role="status" className="text-sm text-secondary">
        Fila vazia.
      </p>
    )

  return (
    <QueuedStrip
      items={items}
      onRemove={remove}
      onMoveUp={moveUp}
      onSteer={remove}
      canSteer={scenario === 'queue-waiting'}
      onRetry={(item) => update(item.id, { failed: undefined })}
      onPromote={(item) =>
        update(item.id, {
          computerWait: {
            waitId: item.id,
            runtimeLabel: COMPUTER,
            expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
          },
        })
      }
    />
  )
}

function ExpiredQueue() {
  const [draft, setDraft] = useState<string>()

  return (
    <>
      <ComputerWaitRecoveryCards
        items={[
          {
            waitId: 'fixture-expired',
            messageId: FIRST.id,
            text: FIRST.text,
            status: 'expired',
            runtimeLabel: COMPUTER,
            expiresAt: new Date(openedAt - 60 * 1000).toISOString(),
          },
        ]}
        sessionId={FIXTURE_SESSION}
        teamId={FIXTURE_TEAM}
        insert={setDraft}
      />
      {draft && (
        <div className="rounded-lg bg-surface-muted p-3 text-sm text-secondary" role="status">
          <strong>Rascunho preparado</strong>
          <p>{draft}</p>
        </div>
      )}
    </>
  )
}

export function QueueScenario({ scenario }: { scenario: Scenario }) {
  return scenario === 'queue-expired' ? <ExpiredQueue /> : <QueuedMessages scenario={scenario} />
}
