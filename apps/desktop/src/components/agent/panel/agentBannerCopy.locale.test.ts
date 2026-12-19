import assert from 'node:assert/strict'
import test from 'node:test'

Object.assign(globalThis, {
  window: { addEventListener() {} },
  localStorage: { getItem: () => 'pt-BR' },
})
const { reachabilityCopy } = await import('./agentBannerCopy.ts')

test("an outdated CLI's refusal is shown in the app’s language", () => {
  const instance = {
    id: 'local_u-alex_d1',
    provider: 'claude-code',
    label: 'Claude Code',
    status: 'active',
    kind: 'local',
    createdAt: '2026-01-01T00:00:00Z',
    local: {
      ownerUserId: 'u-alex',
      deviceId: 'd1',
      deviceLabel: 'Studio Mac',
      online: true,
      signedIn: false,
      probeError:
        'Claude Code 2.1.318 is too old to run here. Update Claude Code to 2.1.326 or newer, then try again.',
    },
  }
  const copy = reachabilityCopy(
    'signIn',
    { value: instance, options: [instance] },
    { kind: 'cli' },
    { run() {}, canAsk: () => false },
  )

  assert.equal(
    copy.text,
    'A versão 2.1.318 de Claude Code é antiga demais para rodar aqui. Atualize Claude Code para 2.1.326 ou uma versão mais recente e tente de novo.',
  )
  assert.equal(copy.action, null)
})
