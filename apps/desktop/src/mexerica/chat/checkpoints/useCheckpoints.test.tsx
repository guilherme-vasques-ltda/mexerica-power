// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { act } from 'react'

import { CurrentUserContext } from '../../../hooks/useCurrentUser'
import { renderUi } from '../../project-workspaces/ui-test-fixtures'

import { useTurns } from './useCheckpoints'

import type { UndoTurn } from '../../../../shared/mexerica/turn-undo-screen'

test('an account change drops cached rounds and late reads for the same conversation', async () => {
  const row: UndoTurn = {
    checkpointId: 'first-account',
    turnKey: 'round-key',
    startedAt: 0,
    endedAt: 1,
    created: 1,
    modified: 0,
    deleted: 0,
    more: 0,
    undone: false,
  }
  const late = Promise.withResolvers<UndoTurn[]>()
  let result = Promise.resolve([row])

  function Checkpoint({ version }: { version: string }) {
    return (
      <div>
        {useTurns('same-session', version)
          .map((item) => item.checkpointId)
          .join(',')}
      </div>
    )
  }

  const view = (id: string, version: string) => (
    <CurrentUserContext.Provider value={{ id } as never}>
      <Checkpoint version={version} />
    </CurrentUserContext.Provider>
  )

  await renderUi(
    async () => {
      Object.assign(window.api, { mexericaCheckpoints: () => result })

      return view('a', 'first')
    },
    async ({ body, render }) => {
      assert.equal(body.textContent, 'first-account')
      result = late.promise
      await render(view('a', 'second'))
      result = Promise.resolve([])
      await render(view('b', 'second'))
      assert.equal(body.textContent, '')
      await act(async () => late.resolve([row]))
      assert.equal(body.textContent, '')
    },
  )
})
