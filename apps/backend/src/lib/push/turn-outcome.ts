// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

import { isEmptyTurnText } from '@/lib/claude-code-preview/empty-turn'
import { BRAND_NAME } from '@/mexerica/brand'
import { normalizeLanguage } from '@/mexerica/error-copy'

import type { SupportedLanguage } from '@/mexerica/error-copy'

export function conversationTitle(
  conversation: { title?: string; firstMessage?: string } | null,
): string {
  const title = conversation?.title?.trim()

  if (title) return title

  return truncate(conversation?.firstMessage?.trim() ?? '', 60) || BRAND_NAME
}

export type TurnOutcome =
  | { kind: 'finished'; text: string }
  | { kind: 'approval'; toolName?: string }
  | { kind: 'failed'; cause: string }

export type TurnFacts = {
  frames: readonly string[]
  aborted: boolean
  awaitingAuthorization?: boolean
  awaitingDecision?: string
}

// The client resumes these on its own, or another replica picks the turn up.
const SILENT_PAUSES = new Set(['model-silence', 'tool-execution-timeout', 'shutdown'])

const PAUSE_CAUSES: Record<string, string> = {
  'output-budget': 'The agent reached its output limit before finishing.',
  'content-filter': 'The response was blocked by a content filter.',
}

const NOTIFICATION_MAX_CHARS = 200

type Payload = Record<string, unknown> & { type: string }

function parseFrame(frame: string): Payload | null {
  if (!frame.startsWith('data: ')) return null
  try {
    const payload = JSON.parse(frame.slice('data: '.length).trimEnd()) as unknown

    if (payload && typeof payload === 'object' && typeof (payload as Payload).type === 'string') {
      return payload as Payload
    }
  } catch {
    return null
  }

  return null
}

function stringField(payload: Payload, key: string): string | undefined {
  const value = payload[key]

  return typeof value === 'string' && value.length > 0 ? value : undefined
}

type FrameScan = {
  finalText: string
  approvalTool?: string
  sawApproval: boolean
  errorText?: string
  terminal?: { type: string; reason?: string }
}

function isStepBoundary(type: string): boolean {
  return type.startsWith('tool-') || type.startsWith('reasoning')
}

function scanFrames(frames: readonly string[]): FrameScan {
  const toolNames = new Map<string, string>()
  const scan: FrameScan = { finalText: '', sawApproval: false }
  let textClosed = false

  for (const frame of frames) {
    const payload = parseFrame(frame)

    if (!payload) continue
    const { type } = payload
    const toolCallId = stringField(payload, 'toolCallId')
    const toolName = stringField(payload, 'toolName')

    if (toolCallId && toolName) toolNames.set(toolCallId, toolName)
    if (type === 'text-start') {
      scan.finalText = ''
      textClosed = false
    } else if (type === 'text-delta') {
      if (textClosed) scan.finalText = ''
      textClosed = false
      scan.finalText += stringField(payload, 'delta') ?? ''
    } else if (type === 'tool-approval-request') {
      scan.sawApproval = true
      scan.approvalTool = toolCallId ? toolNames.get(toolCallId) : undefined
    } else if (type === 'error') {
      scan.errorText = stringField(payload, 'errorText') ?? 'The agent stopped with an error.'
    } else if (type === 'atlas-turn-complete' || type === 'atlas-turn-paused') {
      scan.terminal = { type, reason: stringField(payload, 'reason') }
    }
    if (isStepBoundary(type)) textClosed = true
  }

  return scan
}

export function approvalToolName(frames: readonly string[]): string | undefined {
  return scanFrames(frames).approvalTool
}

function pausedOutcome(reason: string | undefined, aborted: boolean): TurnOutcome | null {
  if (!reason || SILENT_PAUSES.has(reason)) return null
  if (reason === 'stream-ended-without-result' && aborted) return null

  return {
    kind: 'failed',
    cause: PAUSE_CAUSES[reason] ?? 'The agent stopped before finishing this turn.',
  }
}

export function classifyTurn(facts: TurnFacts): TurnOutcome | null {
  const scan = scanFrames(facts.frames)

  if (scan.errorText && !facts.aborted) {
    return { kind: 'failed', cause: scan.errorText.trim().split('\n')[0] ?? scan.errorText }
  }
  if (!scan.terminal) return null
  if (scan.terminal.type === 'atlas-turn-paused') {
    return pausedOutcome(scan.terminal.reason, facts.aborted)
  }
  if (facts.awaitingDecision === 'client-tool') return null
  if (facts.awaitingDecision || facts.awaitingAuthorization || scan.sawApproval) {
    return { kind: 'approval', ...(scan.approvalTool ? { toolName: scan.approvalTool } : {}) }
  }

  return { kind: 'finished', text: isEmptyTurnText(scan.finalText) ? '' : scan.finalText }
}

export function plainText(input: string): string {
  // A preview may end inside a code block or a link's URL; those go too.
  return input
    .replaceAll(/```[\s\S]*?(?:```|$)/g, '(code)')
    .replaceAll(/\]\([^()\s]*(?:\)|$)/g, '')
    .replaceAll(/[*~`[\]]+/g, '')
    .replaceAll(/_+/g, keepInWord)
    .replaceAll(/^[ \t]*(?:#{1,6}|>|[-+]|\d+\.)[ \t]/gm, '')
    .replaceAll(/\s+/g, ' ')
    .trim()
}

const WORD = /[\p{L}\p{N}]/u

/** An underscore inside a word marks no emphasis: NUPHOS_AGENT_HOME stays. */
function keepInWord(run: string, at: number, text: string): string {
  return WORD.test(text[at - 1] ?? '') && WORD.test(text[at + run.length] ?? '') ? run : ''
}

export function truncate(text: string, max = NOTIFICATION_MAX_CHARS): string {
  const chars = Array.from(text)

  return chars.length <= max ? text : `${chars.slice(0, max).join('')}…`
}

// Push templates in the person's language (MEP-402), keyed by the account's
// saved language. The agent's own words pass through untouched — it already
// answers in the person's language. A raw tool name only rides along in
// English, where it was already shown; other languages get the plain ask.
const PUSH_COPY: Record<
  SupportedLanguage,
  {
    plan: (number: number) => string
    approval: string
    approvalTool: (toolName: string) => string
    finishedNoText: string
    outputBudget: string
    contentFilter: string
    failedDefault: string
  }
> = {
  en: {
    plan: (n) => `Plan #${String(n)} is waiting for approval`,
    approval: 'Waiting for your approval',
    approvalTool: (tool) => truncate(`Waiting for your approval: ${tool}`),
    finishedNoText: 'The agent finished without a text response.',
    outputBudget: 'The agent reached its output limit before finishing.',
    contentFilter: 'The response was blocked by a content filter.',
    failedDefault: 'The agent stopped before finishing this turn.',
  },
  'pt-BR': {
    plan: (n) => `O plano #${String(n)} está esperando aprovação`,
    approval: 'Esperando a sua aprovação',
    approvalTool: () => 'Esperando a sua aprovação',
    finishedNoText: 'O bot terminou sem responder com texto.',
    outputBudget: 'O bot atingiu o limite de resposta antes de terminar.',
    contentFilter: 'A resposta foi bloqueada por um filtro de conteúdo.',
    failedDefault: 'O bot parou antes de terminar esta resposta.',
  },
  es: {
    plan: (n) => `El plan #${String(n)} está esperando aprobación`,
    approval: 'Esperando tu aprobación',
    approvalTool: () => 'Esperando tu aprobación',
    finishedNoText: 'El agente terminó sin responder con texto.',
    outputBudget: 'El agente llegó a su límite de respuesta antes de terminar.',
    contentFilter: 'La respuesta fue bloqueada por un filtro de contenido.',
    failedDefault: 'El agente se detuvo antes de terminar esta respuesta.',
  },
  fr: {
    plan: (n) => `Le plan #${String(n)} attend ton approbation`,
    approval: 'En attente de ton approbation',
    approvalTool: () => 'En attente de ton approbation',
    finishedNoText: 'L’agent a terminé sans réponse texte.',
    outputBudget: 'L’agent a atteint sa limite de réponse avant de terminer.',
    contentFilter: 'La réponse a été bloquée par un filtre de contenu.',
    failedDefault: 'L’agent s’est arrêté avant de terminer cette réponse.',
  },
  id: {
    plan: (n) => `Rencana #${String(n)} menunggu persetujuanmu`,
    approval: 'Menunggu persetujuanmu',
    approvalTool: () => 'Menunggu persetujuanmu',
    finishedNoText: 'Agen selesai tanpa jawaban teks.',
    outputBudget: 'Agen mencapai batas jawabannya sebelum selesai.',
    contentFilter: 'Jawaban diblokir filter konten.',
    failedDefault: 'Agen berhenti sebelum menyelesaikan giliran ini.',
  },
  ja: {
    plan: (n) => `プラン #${String(n)} が承認待ちです`,
    approval: 'あなたの承認を待っています',
    approvalTool: () => 'あなたの承認を待っています',
    finishedNoText: 'エージェントはテキストの返答なしに終了しました。',
    outputBudget: 'エージェントは終了前に出力上限に達しました。',
    contentFilter: 'コンテンツフィルターにより回答がブロックされました。',
    failedDefault: 'エージェントはこのターンを終える前に停止しました。',
  },
  ko: {
    plan: (n) => `계획 #${String(n)}이(가) 승인을 기다리고 있습니다`,
    approval: '승인을 기다리고 있습니다',
    approvalTool: () => '승인을 기다리고 있습니다',
    finishedNoText: '에이전트가 텍스트 답변 없이 종료했습니다.',
    outputBudget: '에이전트가 완료 전에 출력 한계에 도달했습니다.',
    contentFilter: '콘텐츠 필터로 응답이 차단되었습니다.',
    failedDefault: '에이전트가 이 차례를 마치기 전에 멈췄습니다.',
  },
  th: {
    plan: (n) => `แผน #${String(n)} กำลังรอการอนุมัติ`,
    approval: 'กำลังรอการอนุมัติจากคุณ',
    approvalTool: () => 'กำลังรอการอนุมัติจากคุณ',
    finishedNoText: 'เอเจนต์จบโดยไม่มีคำตอบแบบข้อความ',
    outputBudget: 'เอเจนต์ถึงขีดจำกัดคำตอบก่อนจบ',
    contentFilter: 'คำตอบถูกบล็อกโดยตัวกรองเนื้อหา',
    failedDefault: 'เอเจนต์หยุดก่อนจบรอบนี้',
  },
  'zh-Hans': {
    plan: (n) => `计划 #${String(n)} 等待批准`,
    approval: '等待你的批准',
    approvalTool: () => '等待你的批准',
    finishedNoText: '代理已结束，但没有文本回复。',
    outputBudget: '代理在完成前已达输出上限。',
    contentFilter: '回复被内容过滤器拦截。',
    failedDefault: '代理在完成本轮前已停止。',
  },
  'zh-Hant': {
    plan: (n) => `計畫 #${String(n)} 等待批准`,
    approval: '等待你的批准',
    approvalTool: () => '等待你的批准',
    finishedNoText: '代理已結束，但沒有文字回覆。',
    outputBudget: '代理在完成前已達輸出上限。',
    contentFilter: '回覆被內容過濾器攔截。',
    failedDefault: '代理在完成本輪前已停止。',
  },
}

export function outcomeBody(
  outcome: TurnOutcome,
  planNumber: number | null,
  language: string | null = null,
): string {
  const copy = PUSH_COPY[normalizeLanguage(language) ?? 'en']

  if (planNumber != null) return copy.plan(planNumber)
  switch (outcome.kind) {
    case 'finished':
      return truncate(plainText(outcome.text)) || copy.finishedNoText
    case 'approval':
      return outcome.toolName ? copy.approvalTool(outcome.toolName) : copy.approval
    case 'failed':
      // Known pause causes are server templates: say them in the person's
      // language. Anything else is the run's own error text, passed through.
      if (outcome.cause === PAUSE_CAUSES['output-budget']) return copy.outputBudget
      if (outcome.cause === PAUSE_CAUSES['content-filter']) return copy.contentFilter
      if (outcome.cause === 'The agent stopped before finishing this turn.')
        return copy.failedDefault

      return truncate(outcome.cause)
  }
}
