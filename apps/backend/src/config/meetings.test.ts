// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { afterEach, describe, expect, test } from 'bun:test'

import {
  buildRecallTranscriptProvider,
  isTeamAllowedGlobalRecall,
  meetingsConfig,
} from './meetings'

const KEYS = [
  'MEETING_NEW_JOINS_PAUSED',
  'RECALL_API_KEY',
  'RECALL_WEBHOOK_SECRET',
  'RECALL_REGION',
  'RECALL_TRANSCRIPT_PROVIDER',
  'RECALL_STT_PROVIDER',
  'RECALL_DEEPGRAM_MODEL',
  'RECALL_STT_LANGUAGE',
  'RECALL_SEPARATE_STREAMS',
  'RECALL_ALLOWED_TEAMS',
  'RECALL_MAX_BOTS_PER_TEAM_PER_DAY',
  'RECALL_MAX_CONCURRENT_BOTS_PER_TEAM',
  'RECALL_WAITING_ROOM_TIMEOUT_SECONDS',
  'RECALL_NOONE_JOINED_TIMEOUT_SECONDS',
  'RECALL_MAX_DURATION_SECONDS',
] as const
const saved = Object.fromEntries(KEYS.map((key) => [key, process.env[key]]))

function setEnv(overrides: Partial<Record<(typeof KEYS)[number], string>> = {}) {
  for (const key of KEYS) delete process.env[key]
  process.env.RECALL_API_KEY = 'key'
  process.env.RECALL_WEBHOOK_SECRET = 'whsec_x'
  for (const [key, value] of Object.entries(overrides)) {
    process.env[key] = value
  }
}

afterEach(() => {
  for (const key of KEYS) {
    if (saved[key] === undefined) delete process.env[key]
    else process.env[key] = saved[key]
  }
})

test('new joins can be paused with either account configuration and a typo does not reopen them', () => {
  setEnv({ RECALL_API_KEY: '' })
  expect(meetingsConfig().newJoinsPaused).toBe(false)
  for (const value of ['true', '1', 'TRUE', ' typo ']) {
    setEnv({ RECALL_API_KEY: '', MEETING_NEW_JOINS_PAUSED: value })
    expect(meetingsConfig().newJoinsPaused).toBe(true)
  }
  for (const value of ['false', '0']) {
    setEnv({ MEETING_NEW_JOINS_PAUSED: value })
    expect(meetingsConfig().newJoinsPaused).toBe(false)
  }
})

describe('RECALL_TRANSCRIPT_PROVIDER', () => {
  test('is passed to Recall as the JSON given', () => {
    setEnv({
      RECALL_TRANSCRIPT_PROVIDER:
        '{"soniox_streaming":{"model":"stt-rt-v6","language_hints":["zh","en"]}}',
    })

    expect(meetingsConfig().recall?.transcriptProvider).toEqual({
      soniox_streaming: { model: 'stt-rt-v6', language_hints: ['zh', 'en'] },
    })
  })

  test('unset leaves the built-in provider', () => {
    setEnv()

    expect(meetingsConfig().recall?.transcriptProvider).toBeUndefined()
  })

  test('a bare provider name is refused at startup', () => {
    setEnv({ RECALL_TRANSCRIPT_PROVIDER: 'soniox_streaming' })

    expect(() => meetingsConfig()).toThrow()
    setEnv({ RECALL_TRANSCRIPT_PROVIDER: '["soniox_streaming"]' })

    expect(() => meetingsConfig()).toThrow('JSON object')
  })
})

describe('MEP-827 defaults, allowlist and region validation', () => {
  test('defaults to fail-closed allowlist, 5 min timeouts, 2h cap and 1 concurrent bot', () => {
    setEnv()
    const recall = meetingsConfig().recall

    expect(recall).toMatchObject({
      region: 'us-west-2',
      sttProvider: 'deepgram',
      deepgramModel: 'nova-3',
      sttLanguage: 'multi',
      useSeparateStreams: false,
      allowedTeams: [],
      botsPerTeamPerDay: 20,
      maxConcurrentBotsPerTeam: 1,
      waitingRoomTimeoutSeconds: 300,
      nooneJoinedTimeoutSeconds: 300,
      maxDurationSeconds: 7_200,
    })
    expect(isTeamAllowedGlobalRecall('team-a', recall)).toBe(false)
  })

  test('buildRecallTranscriptProvider defaults to Deepgram nova-3 multilingual and supports per-call language', () => {
    expect(buildRecallTranscriptProvider({})).toEqual({
      deepgram_streaming: { model: 'nova-3', language: 'multi' },
    })
    expect(buildRecallTranscriptProvider({ language: 'pt-BR' })).toEqual({
      deepgram_streaming: { model: 'nova-3', language: 'pt-BR' },
    })
    expect(buildRecallTranscriptProvider({ sttProvider: 'recallai', language: 'multi' })).toEqual({
      recallai_streaming: { mode: 'prioritize_low_latency', language_code: 'auto' },
    })
  })

  test('RECALL_ALLOWED_TEAMS grants listed teams or * for all teams', () => {
    setEnv({ RECALL_ALLOWED_TEAMS: 'team-a, team-b' })
    const listed = meetingsConfig().recall

    expect(isTeamAllowedGlobalRecall('team-a', listed)).toBe(true)
    expect(isTeamAllowedGlobalRecall('team-b', listed)).toBe(true)
    expect(isTeamAllowedGlobalRecall('team-c', listed)).toBe(false)

    setEnv({ RECALL_ALLOWED_TEAMS: '*' })
    expect(isTeamAllowedGlobalRecall('any-team', meetingsConfig().recall)).toBe(true)
  })

  test('rejects unknown RECALL_REGION host prefixes', () => {
    setEnv({ RECALL_REGION: 'eu-central-1' })
    expect(meetingsConfig().recall?.region).toBe('eu-central-1')

    setEnv({ RECALL_REGION: 'evil.example.com#' })
    expect(() => meetingsConfig()).toThrow('RECALL_REGION')
  })

  test('accepts configured timeout, duration and concurrency bounds', () => {
    setEnv({
      RECALL_WAITING_ROOM_TIMEOUT_SECONDS: '180',
      RECALL_NOONE_JOINED_TIMEOUT_SECONDS: '240',
      RECALL_MAX_DURATION_SECONDS: '3600',
      RECALL_MAX_CONCURRENT_BOTS_PER_TEAM: '3',
    })

    expect(meetingsConfig().recall).toMatchObject({
      waitingRoomTimeoutSeconds: 180,
      nooneJoinedTimeoutSeconds: 240,
      maxDurationSeconds: 3600,
      maxConcurrentBotsPerTeam: 3,
    })
  })
})
