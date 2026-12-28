import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { createElement } from 'react'

import { createWorkspaceTab } from '../workspaceTabFactory'

import type { WorkspaceTabState } from '../workspaceTabState'

let refuse: (reason: Error) => void

void mock.module('../../lib/kubernetesCluster', () => ({
  connectKubernetesCluster: () =>
    new Promise((_resolve, reject) => {
      refuse = reject
    }),
  clusterScopeFromSelection: () => null,
}))

const scope = {
  kind: 'cluster',
  teamId: 'team',
  parentKind: 'gcp-project',
  parentId: 'project',
  provider: 'gcp',
  region: 'us-west1-a',
  clusterName: 'prod',
  serviceAccountId: 'old',
  roleId: 'old',
} as const

for (const change of [{ serviceAccountId: 'new' }, { roleId: 'new' }]) {
  test(`a failure of the old ${Object.keys(change)[0]} leaves the new one alone`, async () => {
    const { Window } = await import('happy-dom')
    const dom = new Window()
    const values = {
      window: dom,
      document: dom.document,
      navigator: dom.navigator,
      localStorage: dom.localStorage,
      IS_REACT_ACT_ENVIRONMENT: true,
    }
    const original = Object.keys(values).map(
      (key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const,
    )

    for (const [key, value] of Object.entries(values))
      Object.defineProperty(globalThis, key, { configurable: true, value })
    const { act } = await import('react')
    const { createRoot } = await import('react-dom/client')
    const { useWorkspaceClusterEntry } = await import('./useWorkspaceClusterEntry')
    let tab: WorkspaceTabState = { ...createWorkspaceTab('team'), scope }
    const tabs = [tab]
    const mountedTabIds = new Set([tab.id])
    const updateTab = (_id: string, update: (t: WorkspaceTabState) => WorkspaceTabState) => {
      tab = update(tab)
    }
    const Shell = () => {
      useWorkspaceClusterEntry({ tabs, activeTabId: tab.id, mountedTabIds, updateTab } as never)

      return null
    }
    const root = createRoot(dom.document.createElement('div') as unknown as HTMLElement)

    try {
      await act(async () => root.render(createElement(Shell)))
      assert.equal(tab.switching, true)
      tab = { ...tab, scope: { ...scope, ...change } }
      await act(async () => refuse(new Error('denied')))
      assert.equal(tab.switching, false)
      assert.equal(tab.kubeconfigContextError, null)
      await act(async () => root.unmount())
    } finally {
      for (const [key, descriptor] of original) {
        if (descriptor) Object.defineProperty(globalThis, key, descriptor)
        else Reflect.deleteProperty(globalThis, key)
      }
      await dom.happyDOM.close()
    }
  })
}
