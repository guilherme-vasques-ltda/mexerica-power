// The month's voice use of one person, or of one of their Bots, read from what is already kept:
// the usage record (one event per use, counts only) and each Bot's daily audio tool calls. Only
// uses on the person's own key count: what runs on the server's key is not theirs to pay.
import { usageEvents } from '@/mexerica/metering/events'

import { audioUsageCollection } from '../audio-tools/store'

import type { UsageRow } from './estimate'
import type { CostBlock } from './prices'

const BLOCK_OF: Record<string, CostBlock> = {
  'voice-dictation': 'dictation',
  'voice-speech': 'readAloud',
  'voice-live': 'live',
  transcription: 'transcription',
}

/** The UTC month an instant falls in, and its first and next month's first instants. */
export function monthOf(at: Date) {
  const start = new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), 1))
  const end = new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth() + 1, 1))

  return { month: start.toISOString().slice(0, 7), start, end }
}

type Grouped = {
  _id: { service: string; provider: string; model: string | null }
  seconds: number
  chars: number
  uses: number
  speechInput: number
  speechOutput: number
  measuredSpeechUses: number
}

const measuredSpeech = {
  $and: [
    { $eq: ['$service', 'voice-speech'] },
    { $eq: ['$provider', 'google'] },
    { $gt: ['$units.inputTokens', 0] },
    { $gt: ['$units.outputTokens', 0] },
  ],
}

/** One person's month, or only what one of their Bots spent on their key when `botId` is given. */
export async function monthUsage(userId: string, at: Date, botId?: string): Promise<UsageRow[]> {
  const { month, start, end } = monthOf(at)
  const [events, audio] = await Promise.all([
    usageEvents()
      .aggregate<Grouped>([
        {
          $match: {
            payerUserId: userId,
            at: { $gte: start, $lt: end },
            keySource: 'own',
            status: 'ok',
            service: { $in: Object.keys(BLOCK_OF) },
            ...(botId ? { botId } : {}),
          },
        },
        {
          $group: {
            _id: { service: '$service', provider: '$provider', model: '$model' },
            seconds: { $sum: { $ifNull: ['$units.seconds', 0] } },
            chars: { $sum: { $ifNull: ['$units.chars', 0] } },
            uses: { $sum: 1 },
            speechInput: { $sum: { $cond: [measuredSpeech, '$units.inputTokens', 0] } },
            speechOutput: { $sum: { $cond: [measuredSpeech, '$units.outputTokens', 0] } },
            measuredSpeechUses: { $sum: { $cond: [measuredSpeech, 1, 0] } },
          },
        },
      ])
      .toArray(),
    audioUsageCollection()
      .find(
        {
          payerUserId: userId,
          day: { $gte: `${month}-01`, $lt: `${monthOf(end).month}-01` },
          ...(botId ? { botId } : {}),
        },
        { projection: { count: 1 } },
      )
      .toArray(),
  ])
  const rows: UsageRow[] = events.flatMap((group) => {
    const block = BLOCK_OF[group._id.service]

    if (!block) return []

    return [
      {
        block,
        provider: group._id.provider,
        model: group._id.model ?? null,
        amount: block === 'readAloud' ? group.chars : group.seconds,
        uses: group.uses,
        ...(group.measuredSpeechUses > 0 && {
          speechTokens: {
            input: group.speechInput,
            output: group.speechOutput,
            uses: group.measuredSpeechUses,
          },
        }),
      },
    ]
  })
  const calls = audio.reduce((sum, day) => sum + day.count, 0)

  if (calls > 0)
    rows.push({
      block: 'audioTools',
      provider: 'elevenlabs',
      model: null,
      amount: calls,
      uses: calls,
    })

  return rows
}
