import assert from 'node:assert/strict'
import { test } from 'node:test'

import { isVoiceKeyOwnerRequest } from './contract.ts'
import {
  parseTranscriptionPreference,
  transcriptionPreferenceChange,
  transcriptionProviderOf,
} from './transcription.ts'
import { parseTranscriptionCapabilities } from './transcription.ts'

const API = 'https://mexerica.example'
const OFFER = {
  version: 1,
  media: ['audio', 'video'],
  contacts: ['marked', 'all'],
  defaults: { audio: false, video: false, contacts: 'marked' },
  personalKey: true,
  managed: true,
  overage: false,
  botTools: 1,
}
const CHOICE = {
  version: 1,
  providers: ['mamute', 'deepgram'],
  sources: ['whatsapp', 'files', 'meetings'],
}

test('a newer server offers the choice; an older one shows today, with no provider to pick', () => {
  assert.deepEqual(
    parseTranscriptionCapabilities({ transcription: { ...OFFER, choice: CHOICE } }, API)?.choice,
    { providers: ['mamute', 'deepgram'], sources: ['whatsapp', 'files', 'meetings'] },
  )
  const older = parseTranscriptionCapabilities({ transcription: OFFER }, API)

  assert.deepEqual(older, { version: 1, personalKey: true, managed: true, overage: false })
  assert.equal(older && 'choice' in older, false)
})

test('a later choice version, unknown names, or Deepgram without a personal key are left out', () => {
  const read = (transcription: object, api = API) =>
    parseTranscriptionCapabilities({ transcription: { ...OFFER, ...transcription } }, api)?.choice

  assert.equal(read({ choice: { ...CHOICE, version: 2 } }), undefined)
  assert.deepEqual(
    read({ choice: { ...CHOICE, providers: ['acme', 'deepgram'], sources: ['email', 'files'] } }),
    {
      providers: ['deepgram'],
      sources: ['files'],
    },
  )
  assert.deepEqual(read({ personalKey: false, choice: CHOICE }), {
    providers: ['mamute'],
    sources: ['whatsapp', 'files', 'meetings'],
  })
  assert.deepEqual(read({ choice: CHOICE }, 'http://mexerica.example')?.providers, ['mamute'])
  assert.equal(read({ managed: false, choice: { ...CHOICE, providers: ['acme'] } }), undefined)
})

test('the saved choice is read whole or not at all', () => {
  const answer = {
    preference: { provider: 'deepgram', sources: { whatsapp: true, files: false, meetings: true } },
    providers: ['mamute', 'deepgram', 'acme'],
  }

  assert.deepEqual(parseTranscriptionPreference(answer), {
    ...answer,
    providers: ['mamute', 'deepgram'],
  })
  assert.equal(
    parseTranscriptionPreference({
      ...answer,
      preference: { ...answer.preference, sources: { whatsapp: true } },
    }),
    null,
  )
  assert.equal(parseTranscriptionPreference({}), null)
  assert.equal(parseTranscriptionPreference(null), null)
})

test('only a known provider and known sources leave the window', () => {
  assert.deepEqual(transcriptionPreferenceChange({ provider: 'deepgram' }), {
    provider: 'deepgram',
  })
  assert.deepEqual(transcriptionPreferenceChange({ sources: { meetings: false } }), {
    sources: { meetings: false },
  })
  for (const bad of [
    { provider: 'acme' },
    { sources: { email: true } },
    { sources: { files: 'no' } },
    { provider: 'mamute', key: 'secret' },
    {},
    [],
    null,
  ]) {
    assert.equal(transcriptionPreferenceChange(bad), null, JSON.stringify(bad))
  }
})

test('a key goes to the provider named, Mamute when none is, and never to an unknown one', () => {
  assert.equal(transcriptionProviderOf(undefined), 'mamute')
  assert.equal(transcriptionProviderOf('deepgram'), 'deepgram')
  assert.throws(() => transcriptionProviderOf('acme'))
  assert.throws(() => transcriptionProviderOf('../voice'))
})

test('seeing the choice and removing the Deepgram key need no AI sharing notice; saving a key does', () => {
  assert.equal(isVoiceKeyOwnerRequest('GET', '/agent/mexerica-transcription/preferences'), true)
  assert.equal(
    isVoiceKeyOwnerRequest('DELETE', '/agent/mexerica-transcription/keys/deepgram'),
    true,
  )
  assert.equal(isVoiceKeyOwnerRequest('PUT', '/agent/mexerica-transcription/keys/deepgram'), false)
})
