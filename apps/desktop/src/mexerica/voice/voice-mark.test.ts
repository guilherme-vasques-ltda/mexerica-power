import assert from 'node:assert/strict'
import test from 'node:test'

Object.assign(globalThis, {
  window: { addEventListener() {} },
  localStorage: { getItem: () => 'pt-BR' },
})
const { parseMessageMetadata } = await import('../../components/agent/panel/messageMetadata.ts')
const { interruptionText } = await import('../turn-failure/interruption.ts')
const { switchShown, voiceMarkLabel, voiceMarkOf, voiceSuspensionOf, voiceSuspensionText } =
  await import('./voice-mark.ts')

const typed = {
  version: 1,
  sender: { type: 'user', id: 'owner', displayName: 'Owner' },
  source: 'nuphos',
  sentAt: '2026-01-01T00:00:00.000Z',
}
const handed = {
  version: 1,
  sender: { type: 'agent', id: 'task', displayName: 'Task' },
  source: 'agent.thread',
  sourceSessionId: 'task',
  sentAt: '2026-01-01T00:00:00.000Z',
}

test('a server that sends no mark shows nothing: the message is as it always was', () => {
  assert.ok(parseMessageMetadata(typed))
  assert.deepEqual(voiceMarkOf(parseMessageMetadata(typed)), {})
  assert.deepEqual(voiceMarkOf(typed), {})
  assert.deepEqual(voiceMarkOf(null), {})
})

test('the mark the server writes is kept whole, and one that is not whole is no mark', () => {
  const said = parseMessageMetadata({ ...typed, voice: { provider: 'google', proven: false } })

  // The app's own copy of the message keeps the mark as it came.
  assert.deepEqual(voiceMarkOf(said).voice, { provider: 'google', proven: false })
  // What this app does not know of a newer mark is left out.
  assert.deepEqual(voiceMarkOf({ voice: { provider: 'openai', proven: true, extra: 1 } }), {
    voice: { provider: 'openai', proven: true },
  })
  for (const broken of [{ voice: true }, { voice: { provider: 'google' } }, { voice: null }, {}])
    assert.deepEqual(voiceMarkOf(broken), {})
  const partial = parseMessageMetadata({ ...typed, voice: { proven: true } })

  assert.ok(partial)
  assert.deepEqual(voiceMarkOf(partial), {})
})

test('what the person said and what another conversation handed on are labelled apart, with no provider named', () => {
  assert.equal(voiceMarkLabel({ provider: 'google', proven: false }), 'Enviado por voz')
  assert.equal(voiceMarkLabel({ provider: 'openai', proven: true }), 'Enviado por voz')
  assert.equal(
    voiceMarkLabel({ provider: 'a provider of a later server', proven: false }),
    'Enviado por voz',
  )
  const report = parseMessageMetadata({
    ...handed,
    voice: { provider: 'delegated', proven: false },
  })

  const mark = voiceMarkOf(report).voice

  assert.ok(mark)
  assert.equal(voiceMarkLabel(mark), 'Origem: ligação')
})

test('the switch: nothing is said unless the server says a voice request suspends it', () => {
  // An older server, a switch that is off, or one in effect.
  assert.equal(voiceSuspensionOf({ enabled: true, bypass: false }), undefined)
  assert.equal(voiceSuspensionOf({ enabled: true, bypass: true }), undefined)
  assert.equal(voiceSuspensionOf(null), undefined)
  // A reason this app does not know is not shown as this one.
  assert.equal(voiceSuspensionOf({ bypass: false, suspended: { by: 'something else' } }), undefined)
  assert.equal(voiceSuspensionOf({ bypass: false, suspended: 'voice' }), undefined)
})

test('typing is only suggested when the server says it resumes; otherwise the text promises nothing', () => {
  const neutral = 'Acesso total suspenso por um pedido de voz.'
  const text = (suspended: object) => voiceSuspensionText(voiceSuspensionOf({ suspended })!)

  assert.equal(
    text({ by: 'voice', waiting: false, resume: 'type' }),
    'Acesso total suspenso por um pedido de voz. Digite um novo pedido para retomar.',
  )
  assert.equal(
    text({ by: 'voice', waiting: true, resume: 'type' }),
    'Acesso total suspenso por um pedido de voz. Quando o trabalho terminar, digite um novo pedido para retomar.',
  )
  // Nothing waits, and still typing would not resume it (a mark above, a Berga step, a reader
  // who is not the owner): the server leaves `resume` out.
  assert.equal(text({ by: 'voice', waiting: false }), neutral)
  assert.equal(text({ by: 'voice', waiting: true }), neutral)
  // A way to resume this app does not know, or a server that says less: neutral too.
  assert.equal(text({ by: 'voice', waiting: false, resume: 'something newer' }), neutral)
  assert.equal(text({ by: 'voice' }), neutral)
  assert.deepEqual(voiceSuspensionOf({ suspended: { by: 'voice', resume: 'type' } }), {
    waiting: false,
    typing: true,
  })
})

test('a suspended switch is shown as the person set it, so it can really be turned off', () => {
  assert.equal(switchShown({ bypass: true }), true)
  assert.equal(switchShown({ bypass: false }), false)
  // Not in effect, but on: shown on, with the notice.
  const suspended = { bypass: false, suspended: { by: 'voice', waiting: false } }

  assert.equal(switchShown(suspended), true)
  // A reason this app does not know changes nothing of what it shows today.
  assert.equal(switchShown({ bypass: false, suspended: { by: 'something else' } } as never), false)
})

test('a voice request that did not run is said as such; any other stopped turn keeps its own line', () => {
  assert.equal(
    interruptionText('This request was not run. Type it in the app.'),
    'Este pedido de voz não foi executado. Digite o pedido no app.',
  )
  assert.equal(interruptionText('Something else was not run.'), undefined)
})
