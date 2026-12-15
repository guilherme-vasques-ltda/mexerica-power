import { expect, test } from 'bun:test'

import { createUserDecisionTools } from '@/lib/agent/tools-skilled/decision-tools'

import { VAULT_SECRET_DESCRIPTION, vaultDestination } from './vault-secret-card'

test('only a credential card that asks for one secret goes to the Vault', () => {
  expect(vaultDestination({ category: 'credential', secretName: 'BOAT_API_KEY' })).toEqual({
    secretDestination: 'vault',
  })
  for (const input of [
    { category: 'credential' },
    { category: 'preference', secretName: 'BOAT_API_KEY' },
    { category: 'credential', secretName: 'CLINIC', fields: [{ name: 'ID', label: 'ID' }] },
  ])
    expect(vaultDestination(input)).toEqual({})
})

test('every agent is told to open the card and never to ask for a secret in chat', () => {
  const tools = createUserDecisionTools({ agentOrigin: 'user', onExplicitUserDecision: () => {} })
  const description = (tools.request_user_decision as { description: string }).description

  expect(description).toContain(VAULT_SECRET_DESCRIPTION)
  expect(description).toContain('Never ask the user to paste a secret into chat')
  expect(description).toContain('vault_list')
  expect(description).toContain('OTP / 2FA')
  expect(description).toContain('have the user enter it directly in the service')
  expect(description).toContain(
    'Never ask them to send the code to you in chat or on a decision card',
  )
})
