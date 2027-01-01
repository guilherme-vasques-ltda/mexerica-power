// Mexerica: connecting a key to a Pi through the app's own sign-in, and the models it brings.
import { must } from './binding-access-scenarios.ts'
import { until } from './processes.ts'

import type { client } from './binding-access-scenarios.ts'
import type { Json } from './run-pi-common.ts'

type Caller = ReturnType<typeof client>

/** Connects a key to a Pi: answers the sign-in's questions in order, as a person does in its dialog. */
export async function signInPi(as: Caller, teamId: string, runtimeId: string, answers: string[]) {
  const login = `/teams/${teamId}/agent-runtimes/${runtimeId}/login`
  const started = await as('POST', login)

  must(started.status === 202, `the sign-in to start, got ${started.text}`)
  const { attemptId } = started.body as Json
  let last = ''
  let given = 0

  await until(
    'the sign-in to connect',
    async () => {
      const doc = (await as('GET', login)).body as Json

      if (doc.state === 'failed') throw new Error(`failed: ${JSON.stringify(doc)}`)
      if (doc.state === 'connected') return true
      const step = JSON.stringify(doc.step ?? null)

      if (!doc.step || doc.codeSubmitted || step === last) return false
      last = step
      const sent = await as('POST', `${login}/code`, { attemptId, code: answers[given++] })

      must(sent.status === 200, `the answer to be taken, got ${sent.text} for ${step}`)

      return false
    },
    120_000,
  )
}

/** The models of the keys connected on a Pi, by id. */
export async function keyModels(as: Caller, teamId: string, runtimeId: string) {
  const { body } = await as('GET', `/teams/${teamId}/agent-runtimes/${runtimeId}/models`)

  const models = ((body as Json).models as Json[]).filter(({ id }) => String(id).startsWith('key-'))

  for (const { name } of models)
    must(!String(name).startsWith('key-'), 'a name a person can read, got ' + String(name))

  return models.map(({ id }) => String(id))
}
