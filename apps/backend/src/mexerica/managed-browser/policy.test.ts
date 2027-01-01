// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { expect, test } from 'bun:test'

import { localRuntimeId } from '@/lib/agent/devices/local-runtime/address'

import { agentOnlyComputer, managedBrowserBinding, permitsManagedBrowserStream } from './policy'

import type { AgentDevice } from '@/lib/agent/devices/store'

const ref = { userId: 'owner', deviceId: 'computer', provider: 'codex' as const }
const runtime = localRuntimeId(ref)
const pod = { box: { provider: 'k8s', teamId: 'team' } } as const
const newCloud = { box: { provider: 'stock', agentOnly: true, teamId: 'team' } } as const
const legacy = { box: { provider: 'stock', teamId: 'team' } } as const
const personalVps = {}

test('uses the stored provisioning mark, device route and exact team', async () => {
  const load = async (owner: string, id: string) =>
    owner === ref.userId && id === ref.deviceId ? (newCloud as AgentDevice) : null

  expect(await managedBrowserBinding(runtime, 'team', load)).toEqual({ mode: 'managed', ref })
  expect(await managedBrowserBinding(runtime, 'other-team', load)).toEqual({ mode: 'unknown' })
  expect(
    await managedBrowserBinding(localRuntimeId({ ...ref, userId: 'other' }), 'team', load),
  ).toEqual({ mode: 'unknown' })
  expect(agentOnlyComputer(pod)).toBe(true)
  expect(agentOnlyComputer(personalVps)).toBe(false)
  expect(agentOnlyComputer(legacy)).toBe(false)
})

test('admits Agent transport but denies every interactive stream even for the device owner', () => {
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
    expect(permitsManagedBrowserStream(newCloud, 'team', purpose)).toBe(false)
    expect(permitsManagedBrowserStream(pod, 'team', purpose)).toBe(false)
    expect(permitsManagedBrowserStream(legacy, 'team', purpose)).toBe(true)
  }
  expect(permitsManagedBrowserStream(newCloud, 'team', 'transport')).toBe(true)
  expect(permitsManagedBrowserStream(newCloud, 'team', 'managedBrowser')).toBe(true)
  expect(permitsManagedBrowserStream(newCloud, 'other-team', 'managedBrowser')).toBe(false)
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
