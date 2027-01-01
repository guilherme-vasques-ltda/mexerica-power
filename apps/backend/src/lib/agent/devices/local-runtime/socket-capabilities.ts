// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { ENGINE, engineRefusal } from '@/mexerica/engine/report'

import type { LocalRuntimeStatus, TunnelPurpose } from './protocol'
import type { DeviceStreamTarget } from './socket'

const CAPABILITY: Partial<Record<TunnelPurpose, keyof LocalRuntimeStatus>> = {
  attachments: 'localAttachments',
  exec: 'localExec',
  upload: 'localUpload',
  download: 'localDownload',
  terminal: 'localTerminal',
  cua: 'localCua',
  browser: 'localBrowser',
  browserView: 'localBrowserView',
  instances: 'agentInstances',
  storage: 'botStorageDevice',
  botData: 'botDataDevice',
  private: 'privateRoomHost',
  whatsapp: 'whatsappBridge',
  render: 'screenRender',
}

/** Why a connected computer cannot take this stream; the person still reads "offline". */
export function refusal(status: LocalRuntimeStatus | undefined, target: DeviceStreamTarget) {
  const capability = CAPABILITY[target.purpose]

  if (capability && status?.[capability] !== true) return 'capability_missing'
  if (target.provider === ENGINE) return engineRefusal(status?.mexericaEngine, target)
  if (
    target.instanceId !== undefined &&
    !status?.instances?.some(
      (instance) =>
        instance.instanceId === target.instanceId && instance.provider === target.provider,
    )
  ) {
    return 'instance_missing'
  }
}

export function engineSearchReady(
  status: LocalRuntimeStatus | undefined,
  target: DeviceStreamTarget,
  revision: string,
) {
  const { provider, actorId, userId, instanceId, purpose } = target
  const report = status?.mexericaEngine

  return (
    provider === ENGINE &&
    purpose === 'transport' &&
    actorId === userId &&
    Boolean(
      instanceId &&
      !report?.vps &&
      report?.profiles.some(
        (profile) =>
          profile.instanceId === instanceId &&
          profile.ready &&
          profile.kind === 'card' &&
          !profile.sourceInstanceId &&
          profile.publicSearchRevision === revision,
      ),
    )
  )
}
