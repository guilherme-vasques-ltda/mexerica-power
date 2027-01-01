import { expect, test } from 'bun:test'

import { options as team } from '@/lib/test/credential-options-fixture'

import { hasOtherConnections } from './conversation-move-selection'

import type { AgentCredentialSelection } from './types'

const nothing = new Proxy({}, { get: () => [] }) as AgentCredentialSelection
const options = {
  ...team,
  githubInstallations: [],
  personalCredentials: team.personalCredentials.filter(({ provider }) => provider !== 'gmail'),
}

test('a Gmail account is a doubt even where the conversation selected nothing', () => {
  const gmail = team.personalCredentials.filter(({ provider }) => provider === 'gmail')

  expect(hasOtherConnections(nothing, options)).toBe(false)
  expect(hasOtherConnections(nothing, { ...options, personalCredentials: gmail })).toBe(true)
})
