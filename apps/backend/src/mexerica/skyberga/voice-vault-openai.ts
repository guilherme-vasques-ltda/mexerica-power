// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { privateOpenAIRequest } from '@/mexerica/openai-async/privacy'

import { withContentRule } from '../agent-prompt/content-rule'

import { read } from './jev-request'

export const VOICE_VAULT_MODEL = 'gpt-live-1.2'
export const MAX_SDP_BYTES = 16 * 1024

export function voiceSdp(value: unknown): value is string {
  if (
    typeof value !== 'string' ||
    value.length > MAX_SDP_BYTES ||
    !/^v=0\r?\n/.test(value) ||
    /[^\x20-\x7e\r\n]/.test(value)
  )
    return false
  const lines = value.split(/\r?\n/)

  if (lines.some((line) => line.includes('\r'))) return false
  const media = lines.filter((line) => line.startsWith('m='))

  return (
    media.length === 2 &&
    media.some((line) =>
      /^m=audio [1-9]\d{0,4} UDP\/TLS\/RTP\/SAVPF \d{1,3}(?: \d{1,3})*$/.test(line),
    ) &&
    media.some((line) =>
      /^m=application [1-9]\d{0,4} UDP\/DTLS\/SCTP webrtc-datachannel$/.test(line),
    )
  )
}

export async function negotiateVoice(
  key: string,
  sdp: string,
  signal: AbortSignal,
  send = fetch,
): Promise<{ sdp: string } | 'invalid_key' | null> {
  const response = await privateOpenAIRequest(() =>
    send('https://api.openai.com/v1/live/sessions', {
      method: 'POST',
      redirect: 'error',
      signal,
      headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        session: {
          model: VOICE_VAULT_MODEL,
          store: false,
          instructions: withContentRule(
            'You are Skyberga. Respond briefly in the language the user speaks. You hear audio only, cannot see the screen, and cannot take actions or use tools.',
          ),
          client: {
            data_channel: {
              allowed_client_events: ['session.close'],
              allowed_server_events: [
                { type: 'session.started' },
                { type: 'session.closed' },
                { type: 'session.input_transcript.delta' },
                { type: 'session.output_transcript.delta' },
                { type: 'error' },
              ],
            },
          },
        },
        transport: { type: 'webrtc', sdp },
      }),
    }),
  )

  if (response.status !== 201) {
    void response.body?.cancel().catch(() => {})

    return response.status === 401 ? 'invalid_key' : null
  }
  const body = (await read(response, 4 * MAX_SDP_BYTES)) as {
    transport?: { type?: unknown; sdp?: unknown }
  } | null
  const answer = body?.transport?.sdp

  return body?.transport?.type === 'webrtc' && voiceSdp(answer) && !answer.includes(key)
    ? { sdp: answer }
    : null
}
