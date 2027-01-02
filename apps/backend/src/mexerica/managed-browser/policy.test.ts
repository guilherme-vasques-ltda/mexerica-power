// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { expect, test } from 'bun:test'

import { localRuntimeId } from '@/lib/agent/devices/local-runtime/address'

import { agentOnlyComputer, managedBrowserBinding, permitsManagedBrowserStream } from './policy'

import type { AgentDevice } from '@/lib/agent/devices/store'

const ref = { userId: 'owner', deviceId: 'computer', provider: 'codex' as const }
const runtime = localRuntimeId(ref)
const pod = { box: { provider: 'k8s', teamId: 'team' } } as const
const stock = { box: { provider: 'stock', teamId: 'team' } } as const
const instabox = { box: { provider: 'instabox', teamId: 'team' } } as const
const ownInstabox = { box: { ...instabox.box, accountId: 'own-account' } }
const personalVps = {}

test('uses the server-owned device type, device route and exact team', async () => {
  const load = async (owner: string, id: string) =>
    owner === ref.userId && id === ref.deviceId ? (stock as AgentDevice) : null

  expect(await managedBrowserBinding(runtime, 'team', load)).toEqual({ mode: 'managed', ref })
  expect(await managedBrowserBinding(runtime, 'other-team', load)).toEqual({ mode: 'unknown' })
  expect(
    await managedBrowserBinding(localRuntimeId({ ...ref, userId: 'other' }), 'team', load),
  ).toEqual({ mode: 'unknown' })
  expect(agentOnlyComputer(pod)).toBe(true)
  expect(agentOnlyComputer(personalVps)).toBe(false)
  expect(agentOnlyComputer(instabox)).toBe(true)
  expect(agentOnlyComputer(ownInstabox)).toBe(false)
})

test('only a non-device runtime can delegate without a stored computer', async () => {
  const load = async () => null

  expect(await managedBrowserBinding('development-codex', 'team', load)).toEqual({ mode: 'local' })
  expect(await managedBrowserBinding('local_incomplete', 'team', load)).toEqual({ mode: 'unknown' })
  expect(await managedBrowserBinding(runtime, 'team', load)).toEqual({ mode: 'unknown' })
})

test('denies interactive streams even on older cloud devices while preserving personal controls', () => {
  const denied = [
    'browser',
    'browserView',
    'vnc',
    'cua',
    'exec',
    'terminal',
    'file',
    'download',
    'upload',
    'deviceApps',
    'render',
  ] as const

  for (const purpose of denied) {
    expect(permitsManagedBrowserStream(stock, 'team', purpose)).toBe(false)
    expect(permitsManagedBrowserStream(instabox, 'team', purpose)).toBe(false)
    expect(permitsManagedBrowserStream(pod, 'team', purpose)).toBe(false)
    expect(permitsManagedBrowserStream(ownInstabox, 'team', purpose)).toBe(true)
    expect(permitsManagedBrowserStream(personalVps, 'team', purpose)).toBe(true)
  }
  expect(permitsManagedBrowserStream(stock, 'team', 'transport')).toBe(true)
  expect(permitsManagedBrowserStream(stock, 'team', 'exec', true)).toBe(true)
  expect(permitsManagedBrowserStream(stock, 'other-team', 'exec', true)).toBe(false)
  expect(permitsManagedBrowserStream(stock, 'team', 'terminal', true)).toBe(false)
  expect(permitsManagedBrowserStream(stock, 'team', 'managedBrowser')).toBe(true)
  expect(permitsManagedBrowserStream(stock, 'other-team', 'managedBrowser')).toBe(false)
  expect(permitsManagedBrowserStream(personalVps, 'team', 'managedBrowser')).toBe(false)
})

test('cloud work belongs to its original team without giving a person control', async () => {
  const device = { cloudWork: { teamId: 'team', workId: 'job' } }
  const load = async () => device as AgentDevice

  expect(await managedBrowserBinding(runtime, 'team', load)).toEqual({ mode: 'managed', ref })
  expect(await managedBrowserBinding(runtime, 'other', load)).toEqual({ mode: 'unknown' })
  expect(permitsManagedBrowserStream(device, 'team', 'managedBrowser')).toBe(true)
  expect(permitsManagedBrowserStream(device, 'other', 'transport')).toBe(false)
  expect(permitsManagedBrowserStream(device, 'team', 'browser')).toBe(false)
})
