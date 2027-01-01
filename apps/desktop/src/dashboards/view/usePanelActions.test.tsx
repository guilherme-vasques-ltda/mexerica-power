// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { expect, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'

import { atlasError } from '../../api/errors'

import type { DashboardPanel, UpdatePanelInput } from '../schema'

const calls: string[] = []
let sent: UpdatePanelInput | undefined
let failure: Error | undefined

mock.module('../../api', () => ({
  api: {
    dashboardsUpdatePanel: async (
      _team: string,
      _board: string,
      id: string,
      input: UpdatePanelInput,
    ) => {
      calls.push(id)
      sent = input
      if (failure) throw failure
    },
    dashboardsCreatePanel: async (_team: string, _board: string, input: UpdatePanelInput) => {
      calls.push('create')
      sent = input
    },
    dashboardsExecutePanel: async () => calls.push('run'),
  },
}))
mock.module('../../components/ui/toast', () => ({
  toast: {
    error: (_title: string, message: string) => calls.push(message),
    apiError: () => calls.push('generic'),
  },
}))
mock.module('../../i18n/index.ts', () => ({ t: (key: string) => key }))

const { usePanelActions } = await import('./usePanelActions')
const dom = new Window()

Object.assign(globalThis, { window: dom, document: dom.document, IS_REACT_ACT_ENVIRONMENT: true })

const panel = { id: 'a', updatedAt: '2026-12-01T00:00:00.000Z' } as DashboardPanel

async function save(original: DashboardPanel | null, error?: Error) {
  calls.length = 0
  failure = error
  sent = undefined
  let actions!: ReturnType<typeof usePanelActions>

  function Editor() {
    actions = usePanelActions({
      teamId: 'team',
      selectedId: 'board',
      detail: null,
      setDetail: () => {},
      editor: { panel: original },
      setEditor: () => calls.push('closed'),
      setPanelToDelete: () => {},
      panels: [{ ...panel, updatedAt: '2026-12-02T00:00:00.000Z' }],
      dragFromRef: { current: null },
      loadDetail: async () => {
        calls.push('load')
      },
    })

    return null
  }

  const root = createRoot(dom.document.createElement('div') as unknown as HTMLElement)

  try {
    await act(async () => root.render(createElement(Editor)))
    await act(async () => actions.savePanel({ title: 'Draft', kind: 'scalar', code: 'draft' }))
    expect(actions.saving).toBe(false)
  } finally {
    await act(async () => root.unmount())
  }
}

test('save uses the revision opened in the editor even after a background refresh', async () => {
  await save(panel)
  expect(sent).toMatchObject({ expectedUpdatedAt: panel.updatedAt, code: 'draft' })
  expect(calls).toEqual(['a', 'run', 'closed', 'load'])
})

test('a conflict keeps the editor open without executing or retrying', async () => {
  const conflict = atlasError({ code: 'panel_conflict', message: 'private server detail' })

  await save(panel, new Error('Error invoking remote method: ' + conflict.message))
  expect(calls).toEqual(['a', 'This panel changed. Copy your edits before reloading.'])
})

test('ordinary failures still use the standard error handler', async () => {
  await save(panel, new Error('offline'))
  expect(calls).toEqual(['a', 'generic'])
})

test('creation sends no revision', async () => {
  await save(null)
  expect(sent).not.toHaveProperty('expectedUpdatedAt')
  expect(calls).toEqual(['create', 'closed', 'load'])
})
