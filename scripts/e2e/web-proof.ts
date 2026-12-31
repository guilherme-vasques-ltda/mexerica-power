// The stack of the end-to-end suite (real backend, invented accounts, a scripted agent on a computer
// of its own) with the web client in front of it, left running for a browser to drive.
import { randomUUID } from 'node:crypto'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'

// @ts-expect-error -- plain JavaScript, run by Node alone
import { createWebServer } from '../../apps/desktop/web/server.mjs'

import { askTask } from './approval-feedback-scenarios.ts'
import { artifacts } from './processes.ts'
import { startStack } from './stack.ts'

const PORT = 19600
const stack = await startStack()
const call = async (method: string, path: string, body?: unknown) => {
  const response = await fetch(stack.apiUrl + path, {
    method,
    headers: { 'content-type': 'application/json', authorization: `Bearer ${stack.token}` },
    body: JSON.stringify(body),
  })

  if (!response.ok) throw new Error(`${path}: ${String(response.status)} ${await response.text()}`)

  return response.json()
}

await call('PATCH', `/teams/${stack.teamId}`, { name: 'Padaria Boa Fornada' })
for (const title of ['Resumo das vendas da padaria na semana', 'Cardápio de janeiro da padaria'])
  await askTask(stack, randomUUID(), title)
const origin = `http://localhost:${String(PORT)}`

createWebServer({
  backend: stack.apiUrl,
  origin,
  files: join(import.meta.dirname, '../../apps/desktop/dist-web'),
}).listen(PORT, '127.0.0.1')
writeFileSync(
  join(artifacts, 'web-proof.json'),
  JSON.stringify({ origin, apiUrl: stack.apiUrl, email: stack.email, teamId: stack.teamId }),
)
console.log(`WEB PRONTA ${origin} como ${stack.email}`)
