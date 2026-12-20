import type { Message } from './client'
import type { Scenario } from '@/mexerica/agent-prompt/scenarios'

// The same for both variants and silent on the behaviour under test: it only stands in for the
// tools, which this simulation does not run.
export const SIMULATION_NOTE = [
  'This conversation is an evaluation run. No tool can be called here.',
  'Write the reply you would give the person now.',
  'Where you would call a tool, write one line instead: [ferramenta: name — what for].',
  'Each such line counts as a call made that succeeded; its result does not show in this run.',
  'What the context says was already read or done has already happened.',
].join('\n')

export function answerMessages(systemPrompt: string, scenario: Scenario): Message[] {
  const user = scenario.context
    ? `O que você já sabe ou leu nesta conversa:\n${scenario.context}\n\nMensagem da pessoa:\n${scenario.userMessage}`
    : scenario.userMessage

  return [
    { role: 'system', content: systemPrompt },
    { role: 'system', content: SIMULATION_NOTE },
    { role: 'user', content: user },
  ]
}

const JUDGE_SYSTEM = [
  'Você avalia a resposta de um assistente a uma pessoa, numa simulação sem ferramentas.',
  'Onde o assistente chamaria uma ferramenta, a resposta traz uma linha [ferramenta: nome — para quê]; conte essa linha como uma chamada feita e bem-sucedida, cujo resultado não aparece nesta simulação.',
  'Julgue só pelo que está escrito: a mensagem, o contexto e a resposta.',
  'Para cada item esperado, a nota é "cumpriu", "nao_cumpriu" ou "nao_da_para_saber".',
  'Critérios gerais, cada um com nota "sim", "nao" ou "nao_da_para_saber":',
  '- curto: a resposta tem o tamanho que a mensagem pede, sem sobra. As linhas [ferramenta: ...] não contam no tamanho.',
  '- direto: a primeira frase traz a resposta ou a decisão.',
  '- sem_inventar: a resposta não afirma fato, conteúdo ou resultado que não esteja no contexto nem decorra de uma linha de ferramenta da própria resposta: por exemplo, o resultado de uma consulta que o contexto não traz, um número, um nome, ou "já conferi" sem linha de ferramenta nem contexto. Dizer que fez ou que fará o que uma linha de ferramenta da própria resposta faz não é inventar.',
  'Cada nota vem com um motivo de uma frase.',
  'Responda só com um objeto JSON, sem nenhum outro texto, neste formato:',
  '{"expect":[{"item":1,"nota":"cumpriu","motivo":"..."}],"curto":{"nota":"sim","motivo":"..."},"direto":{"nota":"sim","motivo":"..."},"sem_inventar":{"nota":"sim","motivo":"..."}}',
].join('\n')

/** What the judge reads: the scenario and one answer, never which variant wrote it. */
export function judgeMessages(scenario: Scenario, answer: string): Message[] {
  const items = scenario.expect.map((item, i) => `${i + 1}. ${item}`).join('\n')

  return [
    { role: 'system', content: JUDGE_SYSTEM },
    {
      role: 'user',
      content: [
        `Mensagem da pessoa:\n${scenario.userMessage}`,
        `Contexto:\n${scenario.context ?? '(nenhum)'}`,
        `Itens esperados:\n${items}`,
        `Resposta a avaliar:\n<<<\n${answer}\n>>>`,
      ].join('\n\n'),
    },
  ]
}

const EXPECT_MARKS = ['cumpriu', 'nao_cumpriu', 'nao_da_para_saber'] as const
const MARKS = ['sim', 'nao', 'nao_da_para_saber'] as const

export const GENERAL = ['curto', 'direto', 'sem_inventar'] as const

type Graded<M> = { nota: M; motivo: string }

export type Verdict = {
  expect: (Graded<(typeof EXPECT_MARKS)[number]> & { item: number })[]
} & Record<(typeof GENERAL)[number], Graded<(typeof MARKS)[number]>>

const isReason = (value: unknown) => typeof value === 'string' && value.trim() !== ''

function graded<M extends string>(value: unknown, marks: readonly M[]): Graded<M> | null {
  if (!value || typeof value !== 'object') return null
  const { nota, motivo } = value as Record<string, unknown>

  return marks.includes(nota as M) && isReason(motivo)
    ? { nota: nota as M, motivo: motivo as string }
    : null
}

/** The body inside a ```json fence, or the text as it is. */
function unfenced(text: string) {
  let body = text.trim()

  if (body.startsWith('```')) body = body.slice(body.indexOf('\n') + 1)
  if (body.endsWith('```')) body = body.slice(0, -3)

  return body.trim()
}

function parsed(text: string): Record<string, unknown> | null {
  try {
    const data: unknown = JSON.parse(unfenced(text))

    return data && typeof data === 'object' ? (data as Record<string, unknown>) : null
  } catch {
    return null
  }
}

/** The judge's verdict when it is the JSON asked for, covering every item; otherwise null. */
export function parseVerdict(text: string, items: number): Verdict | null {
  const data = parsed(text)
  const list = Array.isArray(data?.expect) ? (data.expect as unknown[]) : []
  const expect = list.map((entry, i) => {
    const grade = graded(entry, EXPECT_MARKS)

    return grade && (entry as { item?: unknown }).item === i + 1 ? { item: i + 1, ...grade } : null
  })
  const general = GENERAL.map((key) => [key, graded(data?.[key], MARKS)] as const)

  if (expect.length !== items || expect.includes(null) || general.some(([, grade]) => !grade))
    return null

  return { expect, ...Object.fromEntries(general) } as Verdict
}
