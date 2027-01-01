// What the menu scenes' message box shows: a plan, a computer, its memory and a used context.
import type { RuntimeControl } from '../../src/components/agent/panel/RuntimeSelector'
import type { RuntimeExecution } from '../../src/lib/runtimeExecution'

const id = 'local_me_mac'
const at = new Date().toISOString()
const soon = new Date(Date.now() + 3 * 3_600_000).toISOString()

const runtime = {
  id,
  provider: 'claude-code' as const,
  label: 'Claude Code',
  status: 'active' as const,
  kind: 'local' as const,
  local: {
    ownerUserId: 'me',
    deviceId: 'mac',
    deviceLabel: 'Mac do escritório',
    signedIn: true,
  },
  createdAt: at,
}

export const runtimeControl: RuntimeControl = {
  teamId: 'team',
  sessionId: 'berga',
  movable: true,
  value: { id, provider: 'claude-code', label: 'Claude Code', status: 'active' },
  options: [runtime],
  quotas: new Map([
    [
      id,
      {
        runtimeId: id,
        provider: 'claude-code' as const,
        fetchedAt: at,
        available: true,
        plan: 'Max',
        windows: [
          { id: 'five_hour', label: '5h', usedPercent: 32, resetsAt: soon },
          { id: 'seven_day', label: '7d', usedPercent: 21, resetsAt: soon },
        ],
      },
    ],
  ]),
  onSelect: () => {},
}

export const modelSession = { sessionId: 'berga', teamId: 'team', runtimeId: id }

export const runtimeState = {
  schemaVersion: 2,
  state: 'idle',
  phase: 'idle',
  epoch: 'e',
  providerEpoch: 'p',
  contextUsage: { model: 'opus', usedTokens: 48_000, limitTokens: 200_000 },
} as unknown as RuntimeExecution

export const sessionConfig = {
  status: 'ready' as const,
  options: [
    {
      id: 'model',
      name: 'Model',
      kind: 'model' as const,
      currentValue: 'opus',
      options: [
        { value: 'opus', name: 'Opus 5.6' },
        { value: 'sonnet', name: 'Sonnet 5.6' },
        { value: 'haiku', name: 'Haiku 5.5' },
      ],
    },
    {
      id: 'effort',
      name: 'Effort',
      kind: 'effort' as const,
      currentValue: 'medium',
      options: [
        { value: 'low', name: 'Low' },
        { value: 'medium', name: 'Medium' },
        { value: 'high', name: 'High' },
      ],
    },
  ],
}

export const devices = {
  boxAvailable: false,
  devices: [
    {
      deviceId: 'mac',
      label: 'Mac do escritório',
      online: true,
      metricsStatus: 'live' as const,
      metrics: {
        sampledAt: at,
        cpuPercent: 18,
        memory: { used: 10.9 * 1024 ** 3, total: 16 * 1024 ** 3 },
        sessions: [],
      },
    },
  ],
}
