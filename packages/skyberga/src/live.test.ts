import { expect, test } from 'bun:test'
import * as sky from '@mexerica/skyberga'
import * as v14 from '@mexerica/skyberga/v1.4'
import * as v13 from '@mexerica/skyberga/v1.3'
import * as v12 from '@mexerica/skyberga/v1.2'
import * as v11 from '@mexerica/skyberga/v1.1'
import { createV14Fixtures, v14Fixtures, v13Fixtures, skybergaFixtures } from './fixtures.ts'

const { configs, commands, snapshots, approval } = v14Fixtures
const { listening, speaking, connecting, off, secure_input, protected_app } = snapshots
const { gemini, openai } = configs
const scope = { sessionId: listening.sessionId, generation: listening.generation }
const grant = {
  ...scope,
  userId: 'u',
  deviceId: 'mac',
  conversationId: 'chat',
  mode: 'background',
} as const
const capture = {
  systemForbidden: false,
  userForbidden: false,
  secureInput: false,
  tapActive: true,
} as const
const facts = {
  currentGrant: grant,
  streamGrant: grant,
  allowAct: true,
  capture,
  consent: true,
} satisfies sky.LiveToolFacts
const audio = {
  ...scope,
  provider: gemini.provider,
  credentialSource: gemini.credentialSource,
  capture,
  consent: true,
} satisfies sky.LiveAudioFacts
const frame = { ...audio, changed: true, nowMs: 1500, lastSentMs: 500 } satisfies sky.LiveFrameFacts

test('1.4 root and subpath preserve earlier versions and separate Live from session IPC', () => {
  expect([v11, v12, v13, v14, sky].map((v) => v.SKYBERGA_CONTRACT_VERSION)).toEqual([
    '1.1',
    '1.2',
    '1.3',
    '1.4',
    '1.4',
  ])
  expect(v11.v14.isLiveCommand).toBe(sky.isLiveCommand)
  expect(sky.SKYBERGA_VERSION).toBe(2)
  expect(sky.SKYBERGA_IPC).toBe(v13.SKYBERGA_IPC)
  expect(sky.JEV_SOURCES).toBe(v13.JEV_SOURCES)
  expect(sky.isSessionSnapshot(v13Fixtures.snapshots.openai)).toBe(true)
  expect(sky.isSessionSnapshot(skybergaFixtures.idle)).toBe(true)
  for (const old of [v11, v12, v13, sky]) {
    expect(old.isSessionCommand(commands.start)).toBe(false)
    expect(old.isSessionSnapshot(listening)).toBe(false)
  }
  expect(Object.values(sky.SKYBERGA_LIVE_IPC)).toEqual([
    'skyberga:v2:live:getSnapshot',
    'skyberga:v2:live:prepareVoiceConnection',
    'skyberga:v2:live:command',
    'skyberga:v2:live:snapshot',
  ])
})

test('fixed-clock examples survive JSON and record a synthetic interruption below the budget', () => {
  const example = JSON.parse(JSON.stringify(createV14Fixtures(100))) as typeof v14Fixtures
  for (const snapshot of Object.values(example.snapshots)) {
    expect(sky.isLiveSnapshot(snapshot)).toBe(true)
    expect(sky.isLiveBroadcastState(snapshot.broadcast)).toBe(true)
    expect(sky.isLiveCommandReply({ ok: true, snapshot })).toBe(true)
  }
  for (const cmd of Object.values(example.commands)) expect(sky.isLiveCommand(cmd)).toBe(true)
  expect(example.snapshots.barge_in.updatedAt - example.snapshots.speaking.updatedAt).toBe(
    example.snapshots.barge_in.broadcast.lastBargeInMs,
  )
  expect(example.snapshots.barge_in.broadcast.lastBargeInMs).toBeLessThan(50)
  expect(sky.isLiveToolRequest(example.approval)).toBe(true)
})

test('Live explicitly selects one of four provider and credential combinations', () => {
  expect(sky.LIVE_PROVIDERS).toEqual([
    'gemini_live',
    'openai_realtime',
    'gemini_duplex',
    'openai_live',
  ])
  expect(sky.LIVE_CREDENTIAL_SOURCES).toEqual(['cloud', 'byok', 'voice_connection'])
  for (const provider of ['gemini_live', 'openai_realtime'] as const) {
    expect(sky.isLiveProvider(provider)).toBe(true)
    for (const credentialSource of sky.LIVE_CREDENTIAL_SOURCES) {
      const simple = {
        provider,
        credentialSource,
        voiceEnabled: true,
        videoEnabled: true,
        maxFps: 1,
      }
      expect(sky.resolveLiveConfig(simple)).toEqual(
        credentialSource === 'voice_connection' ? null : { ...simple, bargeInBudgetMs: 50 },
      )
    }
  }
  for (const bad of [
    null,
    undefined,
    'auto',
    'oauth',
    'gemini',
    'openai',
    'openrouter',
    'mexerica',
  ]) {
    expect(sky.resolveLiveConfig({ ...gemini, provider: bad })).toBeNull()
    expect(sky.resolveLiveConfig({ ...gemini, credentialSource: bad })).toBeNull()
  }
})

test('personal Voice connection is audio only and every start needs its explicit payer offer', () => {
  const config = {
    provider: 'openai_live',
    credentialSource: 'voice_connection',
    voiceEnabled: true,
    videoEnabled: false,
    maxFps: 0,
  } as const
  const proof = { offerId: 'offer-fixture', payer: sky.VOICE_CONNECTION_PAYER }
  const start = { ...commands.start, config }

  expect(sky.isVoiceConnectionConfig(config)).toBe(true)
  expect(sky.isLiveCommand(start)).toBe(false)
  expect(sky.isLiveCommand({ ...start, voiceConnectionConsent: proof })).toBe(true)
  expect(sky.isLiveCommand({ ...commands.start, voiceConnectionConsent: proof })).toBe(false)
  expect(
    sky.isLiveCommand({ ...start, voiceConnectionConsent: { ...proof, payer: 'cloud' } }),
  ).toBe(false)
  expect(sky.isLiveConfig({ ...config, videoEnabled: true, maxFps: 1 })).toBe(false)
  expect(sky.isLiveConfig({ ...config, maxFps: 1 })).toBe(false)
  expect(sky.isLiveConfig({ ...config, provider: 'openai_realtime' })).toBe(false)
  expect(
    sky.isLiveToolRequest({
      ...approval,
      provider: config.provider,
      credentialSource: config.credentialSource,
    }),
  ).toBe(false)
})

test('invalid media, rate and budget fail closed, including non-finite numbers', () => {
  for (const bad of [-1, 0, 1.001, Infinity, NaN, '1', null])
    expect(sky.isLiveConfig({ ...gemini, maxFps: bad })).toBe(false)
  for (const bad of [-1, 0, 51, NaN, Infinity, '50', undefined])
    expect(sky.isLiveConfig({ ...gemini, bargeInBudgetMs: bad })).toBe(false)
  expect(sky.isLiveConfig({ ...gemini, maxFps: 0.25, bargeInBudgetMs: 25 })).toBe(true)
  expect(sky.isLiveConfig({ ...gemini, videoEnabled: false, maxFps: 0 })).toBe(true)
  expect(sky.isLiveConfig({ ...gemini, voiceEnabled: false, videoEnabled: false })).toBe(false)
  expect(sky.isLiveConfig({ ...gemini, videoEnabled: 1 })).toBe(false)
})

test('a start reply cannot change source, provider, media permissions, rate, scope or budget', () => {
  const reply = (snapshot: unknown) =>
    sky.isLiveStartReplyFor(commands.start, { ok: true, snapshot })
  expect(reply(connecting)).toBe(true)
  expect(reply(listening)).toBe(true)
  expect(reply(off)).toBe(false)
  expect(reply({ ...snapshots.openai, ...scope })).toBe(false)
  expect(reply({ ...listening, generation: 4 })).toBe(false)
  expect(reply({ ...listening, sessionId: 'other' })).toBe(false)
  for (const change of [
    { credentialSource: 'byok' },
    { voiceEnabled: false },
    { videoEnabled: false },
    { maxFps: 0.8 },
    { bargeInBudgetMs: 40 },
  ]) {
    const changed = { ...connecting, config: { ...gemini, ...change } }
    expect(sky.isLiveSnapshot(changed)).toBe(true)
    expect(reply(changed)).toBe(false)
  }
})

test('all pause reasons disable mic, screen, playback and actions together', () => {
  expect(sky.LIVE_PAUSE_REASONS).toEqual([
    'protected_app',
    'secure_input',
    'user_interrupted',
    'mic_muted',
    'mic_permission',
    'mic_unavailable',
    'audio_failed',
    'window_lost',
    'screen_permission',
    'provider_disconnected',
    'consent_revoked',
    'cost_cap',
    'usage_unavailable',
  ])
  for (const pausedReason of sky.LIVE_PAUSE_REASONS) {
    const broadcast = { ...protected_app.broadcast, pausedReason }
    const paused = { ...listening, broadcast }
    expect(sky.isLiveSnapshot(paused)).toBe(true)
    for (const key of ['micLive', 'screenLive', 'active', 'speaking'])
      expect(sky.isLiveBroadcastState({ ...broadcast, [key]: true })).toBe(false)
    expect(sky.isLiveBroadcastState({ ...speaking.broadcast, pausedReason })).toBe(false)
    expect(sky.canSendLiveAudio(paused, audio)).toBe(false)
    expect(sky.canSendLiveFrame(paused, frame)).toBe(false)
    expect(sky.routeLiveTool(paused, approval, facts)).toBeNull()
  }
  for (const invalid of ['password', 'unknown', null])
    expect(sky.isLivePauseReason(invalid)).toBe(false)
})

test('broadcast indicators agree with the state, configured provider and enabled streams', () => {
  expect(sky.LIVE_STATES).toEqual([
    'live_off',
    'live_connecting',
    'live_listening',
    'live_speaking',
    'live_paused',
  ])
  for (const state of sky.LIVE_STATES) expect(sky.isLiveState(state)).toBe(true)
  expect(sky.isLiveState('live')).toBe(false)
  for (const snapshot of [off, connecting, secure_input, protected_app]) {
    expect(sky.isLiveBroadcastState({ ...snapshot.broadcast, micLive: true })).toBe(false)
    expect(sky.isLiveBroadcastState({ ...snapshot.broadcast, screenLive: true })).toBe(false)
  }
  expect(sky.isLiveBroadcastState({ ...listening.broadcast, speaking: true })).toBe(false)
  expect(
    sky.isLiveBroadcastState({ ...listening.broadcast, screenLive: false, micLive: false }),
  ).toBe(false)
  expect(sky.isLiveBroadcastState({ ...speaking.broadcast, speaking: false })).toBe(false)
  expect(sky.isLiveSnapshot({ ...listening, config: openai })).toBe(false)
  expect(sky.isLiveSnapshot({ ...off, config: gemini })).toBe(false)
  expect(sky.isLiveSnapshot({ ...listening, config: { ...gemini, videoEnabled: false } })).toBe(
    false,
  )
  expect(sky.isLiveSnapshot({ ...speaking, config: { ...gemini, voiceEnabled: false } })).toBe(
    false,
  )
})

test('telemetry reports deadline misses but rejects invalid measurements and frame counts', () => {
  expect(sky.isLiveBroadcastState({ ...speaking.broadcast, lastBargeInMs: 51.25 })).toBe(true)
  for (const bad of [-1, NaN, Infinity, '5', null]) {
    expect(sky.isLiveBroadcastState({ ...listening.broadcast, lastBargeInMs: bad })).toBe(false)
    expect(sky.isLiveBroadcastState({ ...listening.broadcast, framesSent: bad })).toBe(false)
  }
  for (const bad of [0.5, Number.MAX_SAFE_INTEGER + 1])
    expect(sky.isLiveBroadcastState({ ...listening.broadcast, framesSent: bad })).toBe(false)
})

test('FrameGate requires changed pixels and observes the exact monotonic interval', () => {
  expect(sky.LIVE_FRAME_GATE).toEqual({ width: 256, height: 160 })
  expect(sky.canSendLiveFrame(listening, frame)).toBe(true)
  expect(
    sky.canSendLiveFrame(
      { ...listening, broadcast: { ...listening.broadcast, framesSent: 0 } },
      { ...frame, lastSentMs: null },
    ),
  ).toBe(true)
  for (const change of [
    { changed: false },
    { nowMs: 1499.99 },
    { nowMs: 0 },
    { nowMs: Infinity },
    { lastSentMs: null },
    { lastSentMs: NaN },
  ]) {
    expect(sky.canSendLiveFrame(listening, { ...frame, ...change })).toBe(false)
  }
  const slow = { ...speaking, config: { ...gemini, maxFps: 0.5 } }
  expect(sky.canSendLiveFrame(slow, frame)).toBe(false)
  expect(sky.canSendLiveFrame(slow, { ...frame, nowMs: 2500 })).toBe(true)
})

test('media requires matching live scope, explicit consent and fresh capture facts', () => {
  expect(sky.canSendLiveAudio(speaking, audio)).toBe(true)
  expect(
    sky.canSendLiveAudio(
      { ...listening, broadcast: { ...listening.broadcast, micLive: false } },
      audio,
    ),
  ).toBe(false)
  expect(
    sky.canSendLiveFrame(
      { ...listening, broadcast: { ...listening.broadcast, screenLive: false } },
      frame,
    ),
  ).toBe(false)
  for (const change of [
    { consent: false },
    { capture: null },
    { capture: {} },
    { provider: 'openai_realtime' },
    { credentialSource: 'byok' },
    { sessionId: 'other' },
    { generation: 2 },
    ...Object.keys(capture).map((key) => ({ capture: { ...capture, [key]: key !== 'tapActive' } })),
  ]) {
    expect(sky.canSendLiveFrame(listening, { ...frame, ...change })).toBe(false)
    expect(sky.canSendLiveAudio(listening, { ...audio, ...change })).toBe(false)
  }
})

test('commands accept one closed shape and all five explicit interrupt causes', () => {
  expect(sky.LIVE_BARGE_IN_CAUSES).toEqual(['voice', 'escape', 'pointer', 'keyboard', 'manual'])
  for (const cause of sky.LIVE_BARGE_IN_CAUSES)
    expect(sky.isLiveCommand({ ...commands.interrupt, cause })).toBe(true)
  expect(sky.isLiveCommand({ ...scope, type: 'raiseCap', capMicroUsd: 1_000_000 })).toBe(true)
  for (const bad of [
    { type: 'stopLive' },
    scope,
    { ...scope, type: 'startLive' },
    { ...scope, type: 'bargeIn' },
    { ...scope, type: 'resumeLive' },
    { ...scope, type: 'raiseCap' },
    { ...scope, type: 'raiseCap', capMicroUsd: -1 },
    { ...commands.stop, capMicroUsd: 1_000_000 },
    { ...commands.stop, cause: 'escape' },
    { ...commands.interrupt, cause: 'auto' },
    { ...commands.start, generation: -1 },
    { ...commands.start, sessionId: '' },
    { ...commands.mute, allowAct: true },
    approval,
  ]) {
    expect(sky.isLiveCommand(bad)).toBe(false)
  }
})

test('Live failures bind the provider and keep BYOK key errors out of cloud replies', () => {
  for (const code of sky.LIVE_ERRORS) expect(sky.isLiveError(code)).toBe(true)
  for (const config of [gemini, openai]) {
    const other = config === gemini ? openai.provider : gemini.provider
    for (const cause of ['missing_key', 'invalid_key', 'disconnected']) {
      const error = config.provider + '_' + cause
      expect(sky.isLiveErrorFor({ ...config, credentialSource: 'byok' }, error)).toBe(true)
      expect(sky.isLiveErrorFor({ ...config, credentialSource: 'cloud' }, error)).toBe(
        cause === 'disconnected',
      )
      expect(sky.isLiveErrorFor(config, other + '_' + cause)).toBe(false)
    }
  }
  for (const error of [
    'live_screen_unavailable',
    'live_mic_permission_denied',
    'live_mic_unavailable',
    'live_audio_failed',
    'live_protected_app',
    'live_secure_input',
    'live_consent_revoked',
  ])
    expect(sky.isLiveStartReplyFor(commands.start, { ok: false, error })).toBe(true)
  for (const error of [
    'openai_realtime_disconnected',
    'gemini_live_invalid_key',
    'byok_unavailable',
    'unexpected',
  ])
    expect(sky.isLiveStartReplyFor(commands.start, { ok: false, error })).toBe(false)
})

test('no tokens, free-form errors, raw media, endpoints or other extra fields cross Live IPC', () => {
  for (const key of [
    'apiKey',
    'token',
    'oauth',
    'endpoint',
    'fallback',
    'bytes',
    'pcm',
    'transcript',
    'axToken',
    'message',
  ]) {
    const extra = { [key]: 'private' }
    expect(sky.isLiveConfig({ ...gemini, ...extra })).toBe(false)
    expect(sky.isLiveBroadcastState({ ...speaking.broadcast, ...extra })).toBe(false)
    expect(sky.isLiveSnapshot({ ...listening, ...extra })).toBe(false)
    expect(sky.isLiveCommand({ ...commands.start, ...extra })).toBe(false)
    expect(sky.isLiveCommandReply({ ok: false, error: 'live_comm_error', ...extra })).toBe(false)
    expect(sky.isLiveToolRequest({ ...approval, ...extra })).toBe(false)
  }
})

test('only show, find and check can request read-only processing without allowAct', () => {
  expect(sky.LIVE_TOOLS).toEqual(['show', 'background', 'act', 'find', 'check'])
  const readGrant = { ...grant, mode: 'show' }
  const readFacts = { ...facts, currentGrant: readGrant, streamGrant: readGrant, allowAct: false }
  for (const tool of ['show', 'find', 'check'] as const) {
    const request = { ...approval, tool }
    expect(sky.routeLiveTool(listening, request, readFacts)).toEqual({
      via: 'session-controller',
      policy: 'read_only',
      request,
    })
  }
  for (const tool of [
    'act',
    'background',
    'click',
    'type_text',
    'local_exec',
    'local_cua',
    'approve',
    'run_script',
    'setMode',
  ]) {
    const request = { ...approval, tool }
    expect(sky.routeLiveTool(listening, request, readFacts)).toBeNull()
    expect(sky.isLiveToolRequest(request)).toBe(tool === 'act' || tool === 'background')
  }
})

for (const mode of ['act', 'background'] as const) {
  test(
    mode + ' requires a matching grant and fresh approval through the session controller',
    () => {
      const request = { ...approval, tool: mode }
      const authorized = { ...grant, mode }
      const context = { ...facts, currentGrant: authorized, streamGrant: authorized }
      expect(sky.routeLiveTool(speaking, request, context)).toEqual({
        via: 'session-controller',
        policy: 'approval_required',
        request,
      })
      for (const change of [
        { allowAct: false },
        { allowAct: 1 },
        { consent: false },
        { capture: { ...capture, secureInput: true } },
        { capture: { ...capture, userForbidden: true } },
      ])
        expect(sky.routeLiveTool(listening, request, { ...context, ...change })).toBeNull()
      for (const change of [
        { userId: 'other' },
        { deviceId: 'other' },
        { conversationId: 'other' },
        { sessionId: 'other' },
        { generation: 4 },
        { mode: mode === 'act' ? 'background' : 'act' },
      ]) {
        for (const field of ['currentGrant', 'streamGrant'])
          expect(
            sky.routeLiveTool(listening, request, {
              ...context,
              [field]: { ...authorized, ...change },
            }),
          ).toBeNull()
      }
      for (const change of [
        { generation: 4 },
        { sessionId: 'other' },
        { provider: 'openai_realtime' },
        { credentialSource: 'byok' },
        { approved: true },
        { inputRef: '' },
        { args: {} },
        { grant },
      ]) {
        expect(sky.routeLiveTool(listening, { ...request, ...change }, context)).toBeNull()
      }
    },
  )
}

test('the Live cost estimate rounds up per provider and media, and the cap stays in range', () => {
  const both = { provider: 'gemini_live', voiceEnabled: true, videoEnabled: true } as const

  expect(sky.liveCost(both, 60_000)).toBe(38_000)
  expect(sky.liveCost(both, 1)).toBe(1)
  expect(sky.liveCost(both, -5)).toBe(0)
  expect(sky.liveCost({ ...both, provider: 'openai_realtime' }, 60_000)).toBe(70_000)
  expect(sky.liveCost({ ...both, videoEnabled: false }, 60_000)).toBe(23_000)
  expect(sky.liveCost({ ...both, voiceEnabled: false }, 60_000)).toBe(15_000)
  expect(sky.LIVE_CAP_DEFAULT_CENTS).toBe(100)
  for (const cap of [10, 100, 2000]) expect(sky.isLiveCapCents(cap)).toBe(true)
  for (const cap of [9, 2001, 1.5, '100', null]) expect(sky.isLiveCapCents(cap)).toBe(false)
})
