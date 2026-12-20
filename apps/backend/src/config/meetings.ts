// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { boundedInt, optional, optionalList } from './env'

export const RECALL_REGIONS = ['us-west-2', 'us-east-1', 'eu-central-1', 'ap-northeast-1'] as const
export type RecallRegion = (typeof RECALL_REGIONS)[number]
export const RECALL_STT_PROVIDERS = ['deepgram', 'recallai'] as const
export type RecallSttProvider = (typeof RECALL_STT_PROVIDERS)[number]

export const DEFAULT_WAITING_ROOM_TIMEOUT_SECONDS = 300
export const DEFAULT_NOONE_JOINED_TIMEOUT_SECONDS = 300
export const DEFAULT_MAX_DURATION_SECONDS = 7_200
export const DEFAULT_MAX_CONCURRENT_BOTS_PER_TEAM = 1
export const DEFAULT_STT_PROVIDER: RecallSttProvider = 'deepgram'
export const DEFAULT_DEEPGRAM_MODEL = 'nova-3'
export const DEFAULT_STT_LANGUAGE = 'multi'
export const DEFAULT_SEPARATE_STREAMS = false

/** Bots joining meetings through Recall.ai; unset turns meeting_join off. */
export type RecallMeetingsConfig = {
  apiKey: string
  /** Recall region host prefix, e.g. us-west-2. */
  region: RecallRegion
  /** Workspace verification secret (whsec_…) that signs Recall's webhooks. */
  webhookSecret: string
  /** Recall's `transcript.provider` JSON override; when unset, `sttProvider` is used (default Deepgram Nova-3 multi). */
  transcriptProvider?: object
  /** Real-time STT provider used when `transcriptProvider` is not set (default `deepgram`). */
  sttProvider: RecallSttProvider
  /** Deepgram streaming model (default `nova-3`). */
  deepgramModel: string
  /**
   * Default STT language (`multi` covers 9 of Mexerica's 21 locales on Deepgram Nova-3:
   * en, pt-BR, es, fr, id, zh-CN, ja, ko, th; zh-TW requires explicit monolingual `zh-TW`).
   */
  sttLanguage: string
  /**
   * Whether Recall transcribes per-participant audio streams separately (`~1.8x` real-time STT cost).
   * Defaults to `false` (1.0x fixed mixed stream with speaker-timeline participant labels).
   */
  useSeparateStreams: boolean
  /**
   * Teams allowed to use the server's global Recall.ai account. Empty allows nobody (fail-closed);
   * `*` allows every team (e.g. single-tenant self-host).
   */
  allowedTeams: string[]
  /** Bots one team may send into calls in any 24 hours. */
  botsPerTeamPerDay: number
  /** Active meeting bots one team may keep in calls at the same time. */
  maxConcurrentBotsPerTeam: number
  /** Seconds Recall waits in a waiting room before leaving (default 5 min). */
  waitingRoomTimeoutSeconds: number
  /** Seconds Recall waits in an empty call before leaving (default 5 min). */
  nooneJoinedTimeoutSeconds: number
  /** Hard cap on how long a bot may stay in one call (default 2 hours). */
  maxDurationSeconds: number
}

export type MeetingsConfig = {
  newJoinsPaused: boolean
  recall?: RecallMeetingsConfig
  /** Optional server Google Cloud TTS API key for meeting voice replies (`MEETING_GOOGLE_TTS_API_KEY`). */
  googleTtsApiKey?: string
}

export function isTeamAllowedGlobalRecall(
  teamId: string,
  recall: Pick<RecallMeetingsConfig, 'allowedTeams'> | undefined,
): boolean {
  if (!recall) return false

  return recall.allowedTeams.includes('*') || recall.allowedTeams.includes(teamId)
}

export function buildRecallTranscriptProvider(input: {
  explicitProvider?: object
  sttProvider?: RecallSttProvider
  deepgramModel?: string
  language?: string
}): object {
  if (input.explicitProvider) return input.explicitProvider
  const provider = input.sttProvider ?? DEFAULT_STT_PROVIDER
  const language = input.language?.trim() || DEFAULT_STT_LANGUAGE

  if (provider === 'deepgram') {
    return {
      deepgram_streaming: {
        model: input.deepgramModel?.trim() || DEFAULT_DEEPGRAM_MODEL,
        language,
      },
    }
  }

  return {
    recallai_streaming: {
      mode: 'prioritize_low_latency',
      language_code: language === 'multi' ? 'auto' : language,
    },
  }
}

export function meetingsConfig(): MeetingsConfig {
  const apiKey = optional('RECALL_API_KEY')?.trim()
  const webhookSecret = optional('RECALL_WEBHOOK_SECRET')?.trim()
  const googleTtsApiKey = optional('MEETING_GOOGLE_TTS_API_KEY')?.trim()
  const pause = optional('MEETING_NEW_JOINS_PAUSED')?.trim().toLowerCase()
  const settings: MeetingsConfig = {
    newJoinsPaused: Boolean(pause && pause !== 'false' && pause !== '0'),
    ...(googleTtsApiKey ? { googleTtsApiKey } : {}),
  }

  if (!apiKey || !webhookSecret) return settings

  return {
    ...settings,
    recall: {
      apiKey,
      region: parseRecallRegion(optional('RECALL_REGION')?.trim()),
      webhookSecret,
      transcriptProvider: providerJson(optional('RECALL_TRANSCRIPT_PROVIDER')?.trim()),
      sttProvider: parseSttProvider(optional('RECALL_STT_PROVIDER')?.trim()),
      deepgramModel: optional('RECALL_DEEPGRAM_MODEL')?.trim() || DEFAULT_DEEPGRAM_MODEL,
      sttLanguage: optional('RECALL_STT_LANGUAGE')?.trim() || DEFAULT_STT_LANGUAGE,
      useSeparateStreams: parseBool(optional('RECALL_SEPARATE_STREAMS'), DEFAULT_SEPARATE_STREAMS),
      allowedTeams: optionalList('RECALL_ALLOWED_TEAMS'),
      botsPerTeamPerDay: boundedInt('RECALL_MAX_BOTS_PER_TEAM_PER_DAY', 20, {
        min: 1,
        max: 10_000,
      }),
      maxConcurrentBotsPerTeam: boundedInt(
        'RECALL_MAX_CONCURRENT_BOTS_PER_TEAM',
        DEFAULT_MAX_CONCURRENT_BOTS_PER_TEAM,
        { min: 1, max: 100 },
      ),
      waitingRoomTimeoutSeconds: boundedInt(
        'RECALL_WAITING_ROOM_TIMEOUT_SECONDS',
        DEFAULT_WAITING_ROOM_TIMEOUT_SECONDS,
        { min: 30, max: 1_800 },
      ),
      nooneJoinedTimeoutSeconds: boundedInt(
        'RECALL_NOONE_JOINED_TIMEOUT_SECONDS',
        DEFAULT_NOONE_JOINED_TIMEOUT_SECONDS,
        { min: 30, max: 1_800 },
      ),
      maxDurationSeconds: boundedInt('RECALL_MAX_DURATION_SECONDS', DEFAULT_MAX_DURATION_SECONDS, {
        min: 60,
        max: 28_800,
      }),
    },
  }
}

function parseRecallRegion(raw: string | undefined): RecallRegion {
  if (!raw) return 'us-west-2'
  if ((RECALL_REGIONS as readonly string[]).includes(raw)) return raw as RecallRegion
  throw new TypeError(
    `RECALL_REGION must be one of ${RECALL_REGIONS.join(', ')} (got: ${JSON.stringify(raw)})`,
  )
}

function parseSttProvider(raw: string | undefined): RecallSttProvider {
  if (!raw) return DEFAULT_STT_PROVIDER
  if ((RECALL_STT_PROVIDERS as readonly string[]).includes(raw)) return raw as RecallSttProvider
  throw new TypeError(
    `RECALL_STT_PROVIDER must be one of ${RECALL_STT_PROVIDERS.join(', ')} (got: ${JSON.stringify(raw)})`,
  )
}

function parseBool(raw: string | undefined, fallback: boolean): boolean {
  if (raw === undefined || raw.trim() === '') return fallback
  const lower = raw.trim().toLowerCase()

  if (lower === 'true' || lower === '1') return true
  if (lower === 'false' || lower === '0') return false
  throw new TypeError(`RECALL_SEPARATE_STREAMS must be true or false (got: ${JSON.stringify(raw)})`)
}

function providerJson(raw: string | undefined): object | undefined {
  if (!raw) return undefined
  const value: unknown = JSON.parse(raw)

  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new TypeError('RECALL_TRANSCRIPT_PROVIDER must be a JSON object')

  return value
}
