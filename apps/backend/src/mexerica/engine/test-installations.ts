import { localRuntimeId } from '@/lib/agent/devices/local-runtime/address'
import { ENGINE } from './report'

import type { AgentConversation } from '@/lib/agent/db/shared'
import type { LocalRuntimeInstance } from '@/lib/claude-code-preview/local-runtime-catalog'

const owner = 'user'
const teamId = 'team'
const deviceId = 'device'
const sourceInstanceId = 'ea13398a-e2d8-433e-b84b-e0beae632ec1'
const engineId = 'engine-60ea23a0-a301-4728-925c-1c4b8ff81181'

function installation(provider: 'opencode' | typeof ENGINE): LocalRuntimeInstance {
  const instanceId = provider === ENGINE ? engineId : sourceInstanceId

  return {
    id: localRuntimeId({ userId: owner, deviceId, provider, instanceId }),
    label: provider === 'opencode' ? 'Existing' : 'Built-in',
    provider,
    status: 'active',
    kind: 'local',
    createdAt: '',
    local: {
      deviceId,
      deviceLabel: 'Computer',
      ownerUserId: owner,
      instanceId,
      signedIn: true,
      online: true,
      engine:
        provider === ENGINE
          ? {
              origin: 'embedded',
              version: '1.8.0',
              model: 'sample',
              sourceInstanceId,
              kind: 'card',
            }
          : { origin: 'external', version: '2.0.0' },
    },
  }
}
const external = installation('opencode')
const embedded = installation(ENGINE)
const sourcePick = { model: 'nuphos-custom/sample', effort: 'normal' }

function bot(sessionId: string): AgentConversation {
  return {
    userId: owner,
    teamId,
    sessionId,
    title: 'Example',
    avatar: 'codaba',
    firstMessage: 'hello',
    messageCount: 3,
    createdAt: new Date(),
    lastActiveAt: new Date(),
    agentRuntime: external.provider,
    runtimeId: external.id,
    runtimeLabel: external.label,
    claudeCodePreview: {
      openabSessionId: 'original',
      runtimeUrl: 'previous',
      runtimeDefaults: sourcePick,
    },
  }
}
const request = {
  userId: owner,
  sessionId: 'first',
  teamId,
  fromRuntimeId: external.id,
  runtimeId: embedded.id,
}

export { owner, teamId, deviceId, installation, external, embedded, sourcePick, bot, request }
