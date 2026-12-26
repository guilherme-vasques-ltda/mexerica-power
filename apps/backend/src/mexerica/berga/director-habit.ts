// A habit can only narrow eligibility. Match both original, complete messages, never model output.
import { record } from './history-parts'
import { digest } from './autonomy-store'
import { isVerifiedOwnerHumanMessage } from './autopilot-excerpt'

import type { AgentConversation, AgentMessage } from '@/lib/agent/db/shared'

const operations = [
  {
    key: 'tests',
    request:
      /^(?:(?:rode|execute) (?:os )?testes locais(?: do projeto)?|run (?:the )?local tests)\.?$/iu,
    question:
      /^(?:(?:a preparação terminou\. )?posso (?:rodar|executar) (?:os )?testes locais(?: do projeto| que você pediu)?|(?:may|can|should) i run (?:the )?local tests)\?$/iu,
  },
  {
    key: 'tests',
    request:
      /^(?:ejecuta (?:las )?pruebas locales|lance les tests locaux|führe die lokalen tests aus|esegui i test locali)\.?$/iu,
    question:
      /^(?:¿?puedo ejecutar (?:las )?pruebas locales|puis-je lancer les tests locaux|darf ich die lokalen tests ausführen|posso eseguire i test locali)\?$/iu,
  },
  {
    key: 'types',
    request:
      /^(?:(?:verifique|confira) os tipos(?: do projeto)?|run (?:the )?(?:local )?type ?check)\.?$/iu,
    question:
      /^(?:posso (?:verificar|conferir) os tipos(?: do projeto)?|(?:may|can|should) i run (?:the )?(?:local )?type ?check)\?$/iu,
  },
  {
    key: 'read-report',
    request:
      /^(?:(?:leia|consulte|veja) o relatório local|read the local report|lee el informe local|lis le rapport local|leggi il rapporto locale)\.?$/iu,
    question:
      /^(?:posso (?:ler|consultar|ver) o relatório local|(?:may|can|should) i read the local report|¿?puedo leer el informe local|puis-je lire le rapport local|posso leggere il rapporto locale)\?$/iu,
  },
] as const

export const directorRequestedOperation = (text: string) =>
  operations.find(({ request }) => request.test(text))?.key

export const directorQuestionOperation = (text: string) =>
  operations.find(({ question }) => question.test(text))?.key

function plain(message: AgentMessage) {
  const part = record(message.parts[0])

  return message.parts.length === 1 && part?.type === 'text' && typeof part.text === 'string'
    ? part.text.trim()
    : ''
}

export function directorHabit(row: AgentConversation, messages: AgentMessage[]) {
  const owner = messages.at(-2)
  const last = messages.at(-1)

  if (!owner || !isVerifiedOwnerHumanMessage(owner, row.userId) || last?.role !== 'assistant')
    return
  const action = directorRequestedOperation(plain(owner))

  if (
    !action ||
    directorQuestionOperation(plain(last)) !== action ||
    (row.linkedResources?.length ?? 0) > 1
  )
    return

  return habitFor(row, action)
}

export function habitFor(row: AgentConversation, action: string) {
  const resource = row.linkedResources?.[0]

  return digest([
    'habit-v1',
    row.teamId,
    row.userId,
    action,
    row.mexericaProjectId,
    row.mexericaProjectId ? undefined : row.sessionId,
    row.workspace?.runtimeId ?? row.runtimeId,
    row.workspace?.path,
    resource?.provider,
    resource?.integrationId,
    resource?.resourceId,
  ])
}
