import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import { ConnectorsPage } from '../../mexerica/connectors/ConnectorsPage'

import { WorkspaceSessionPane } from './WorkspaceSessionPane'

import type { WorkspaceController } from './useWorkspaceController'
import type { UserInfo } from '../../types'

// No QueryClientProvider: a team-scoped query started without a team throws here.
const ws = { scope: undefined, connectorsDialog: {} } as unknown as WorkspaceController
const user = { id: 'me' } as UserInfo

test('the session pane mounts nothing team-scoped without a team', () => {
  assert.equal(renderToStaticMarkup(createElement(WorkspaceSessionPane, { ws, user })), '')
})

test('the connectors page mounts nothing outside the main page', () => {
  assert.equal(renderToStaticMarkup(createElement(ConnectorsPage)), '')
})
