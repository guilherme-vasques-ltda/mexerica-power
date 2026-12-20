import {
  MUSE_TERMS_VERSION,
  parseMuseTerms,
  voiceOriginIsSafe,
} from '../../src/mexerica/voice/contract.ts'
import { signedIn } from '../account-request.ts'
import { buildAtlasError } from '../atlas/error.ts'

import { INSECURE_SERVER } from './voice-errors.ts'
import { voiceRequest } from './voice-request.ts'

import type { SignedIn } from '../account-request.ts'

const PATH = '/mexerica-voice/dictation/muse-terms'
const FIRST_AUTHORIZED_NOTICE_VERSION = 2

const supportedVersion = (version: unknown): version is number =>
  typeof version === 'number' &&
  version >= FIRST_AUTHORIZED_NOTICE_VERSION &&
  version === MUSE_TERMS_VERSION

const termsChanged = () => buildAtlasError('Update the app to use Muse', 'voice_muse_terms_changed')

export async function readMuseTerms(account?: SignedIn) {
  return parseMuseTerms(await voiceRequest('GET', PATH, undefined, 200, { account }))
}

export async function acceptMuseTerms(version: unknown) {
  if (!supportedVersion(version)) throw termsChanged()

  return parseMuseTerms(await voiceRequest('PUT', PATH, { version }, 200))
}

export async function revokeMuseTerms() {
  return parseMuseTerms(await voiceRequest('DELETE', PATH, undefined, 200))
}

async function currentMuseTerms(account: SignedIn) {
  const terms = await readMuseTerms(account)

  if (!supportedVersion(terms.version)) throw termsChanged()

  return terms
}

export async function requestMuseKey(method: 'PUT' | 'POST', path: string, body?: { key: string }) {
  const account = await signedIn()

  if (!voiceOriginIsSafe(account.api))
    throw buildAtlasError(INSECURE_SERVER, 'voice_insecure_server')
  await currentMuseTerms(account)

  return voiceRequest(method, path, body, 200, { account })
}

export async function requireMuseDictationVersion(account: SignedIn) {
  const { accepted, version } = await currentMuseTerms(account)

  if (!accepted)
    throw buildAtlasError('Accept the notice about Meta first', 'voice_muse_terms_required')

  return version
}
