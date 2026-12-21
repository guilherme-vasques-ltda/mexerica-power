import { Button } from '../../components/ui/button'

import { sky } from './copy.ts'

import type { SkybergaSettingsState } from './bridge.ts'
import type { SkyKey } from './copy.ts'

export type VoiceConnection = SkybergaSettingsState['openaiLiveVoiceConnection']

const CONNECTION_STATUS: Record<Exclude<VoiceConnection, 'available' | undefined>, SkyKey> = {
  server_unsupported: 'This server does not offer saved Voice connections for Skyberga.',
  not_connected: 'There is no saved OpenAI Voice connection for your account.',
  not_authorized: 'This Voice connection is not available to your current account.',
  unavailable: 'I could not check your Voice connection.',
}

export function LiveVoiceConnection({
  connection,
  disabled,
  onOpenVoice,
}: {
  connection: VoiceConnection
  disabled: boolean
  onOpenVoice: () => void
}) {
  return (
    <div data-live-voice-connection className="space-y-2 rounded-lg bg-surface-sunken p-3">
      {connection === 'available' ? (
        <>
          <div className="space-y-1 text-xs text-secondary">
            <p>{sky('Connection owner: you, in your Mexerica account.')}</p>
            <p>{sky('Billed to: the OpenAI account linked to this Voice connection.')}</p>
          </div>
          <p className="text-xs text-secondary">
            {sky(
              'Only audio goes directly between this Mac and OpenAI. Your screen is not shared.',
            )}
          </p>
        </>
      ) : (
        <p role="status" className="text-xs text-secondary">
          {sky(
            connection
              ? CONNECTION_STATUS[connection]
              : 'This server does not offer saved Voice connections for Skyberga.',
          )}
        </p>
      )}
      <Button size="xs" variant="secondary" disabled={disabled} onClick={onOpenVoice}>
        {sky('Open Voice settings')}
      </Button>
    </div>
  )
}
