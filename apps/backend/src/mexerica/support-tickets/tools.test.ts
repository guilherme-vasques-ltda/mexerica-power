import { describe, expect, test } from 'bun:test'

import { proposeReport, REPORT_CARD, REPORT_TOOL, supportReportToolModule } from './tools'
import { memoryReportStore } from './test-doubles'

import type { ReportToolDeps } from './tools'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

const ctx: PreviewToolContext = {
  userId: 'user-ana',
  teamId: 'team-1',
  sessionId: 'chat-1',
  locale: 'pt-BR',
  agentRuntime: 'nuphos-engine',
  turnHuman: true,
}
const ARGS = {
  title: 'O chat travou',
  description: 'Depois de enviar, o chat parou de rolar. Meu e-mail é ana@example.com.',
  steps: '1. Abrir o chat 2. Enviar',
}

function deps() {
  const { store, docs } = memoryReportStore()
  const frames: Record<string, unknown>[] = []
  const fake: ReportToolDeps = {
    store,
    publish: (_ctx, frame) => {
      frames.push(frame)

      return Promise.resolve()
    },
    now: () => new Date(0),
    available: () => true,
  }

  return { fake, docs, frames }
}

const parse = (result: unknown) =>
  JSON.parse((result as { content: { text: string }[] }).content[0]!.text) as Record<
    string,
    unknown
  >

describe('the Bot proposes a report', () => {
  test('keeps it masked, sends nothing and draws the card', async () => {
    const { fake, docs, frames } = deps()
    const result = await proposeReport(ctx, ARGS, fake)
    const body = parse(result)

    expect(body.sent).toBe(false)
    expect(docs).toHaveLength(1)
    expect(docs[0]).toMatchObject({
      status: 'proposed',
      origin: 'bot',
      kind: 'bug',
      runtime: 'mexerica-engine',
      userId: 'user-ana',
    })
    expect(docs[0]?.description).not.toContain('ana@example.com')
    expect(JSON.stringify(body)).not.toContain('ana@example.com')
    expect(frames).toEqual([
      {
        type: 'tool-input-available',
        toolCallId: `mexerica-support-report-${String(body.reportId)}`,
        toolName: REPORT_CARD,
        input: { mexericaSupportReport: { reportId: body.reportId } },
      },
      {
        type: 'tool-output-available',
        toolCallId: `mexerica-support-report-${String(body.reportId)}`,
        output: { reportId: body.reportId },
      },
    ])
  })

  test('@dev reports keep their source', async () => {
    const { fake, docs } = deps()

    await proposeReport(ctx, { ...ARGS, source: 'dev', kind: 'feature' }, fake)
    expect(docs[0]).toMatchObject({ origin: 'dev', kind: 'feature' })
  })

  test.each([
    ['a missing title', { ...ARGS, title: undefined }],
    ['a short description', { ...ARGS, description: 'short' }],
    ['steps over the limit', { ...ARGS, steps: 'x'.repeat(10_001) }],
  ])('%s is refused', async (_, args) => {
    const { fake, docs } = deps()
    const result = (await proposeReport(ctx, args, fake)) as { isError?: boolean }

    expect(result.isError).toBe(true)
    expect(docs).toHaveLength(0)
  })

  test('the owner’s own message in the Agent’s chat counts as the person’s turn', async () => {
    const { fake, docs } = deps()
    const asked = { ...ctx, turnOrigin: 'trigger' as const, turnHuman: undefined }

    await proposeReport(
      asked,
      { ...ARGS, source: 'dev' },
      { ...fake, ownerPost: () => Promise.resolve(true) },
    )
    expect(docs[0]).toMatchObject({ origin: 'dev', userId: 'user-ana' })
  })

  test('never from an automation or a turn that is not the person’s', async () => {
    for (const turn of [{ turnOrigin: 'trigger' as const }, { turnHuman: false }]) {
      const { fake, docs } = deps()
      const result = (await proposeReport({ ...ctx, ...turn }, ARGS, fake)) as { isError?: boolean }

      expect(result.isError).toBe(true)
      expect(docs).toHaveLength(0)
    }
  })
})

describe('the tool module', () => {
  test('offered only where the server takes reports', () => {
    const on = supportReportToolModule({ available: () => true })
    const off = supportReportToolModule({ available: () => false })

    expect(on.definitions.map((d) => (d as { name: string }).name)).toEqual([REPORT_TOOL])
    expect(off.definitions).toEqual([])
    expect(Object.keys(off.handlers(ctx))).toEqual([])
  })

  test('its description never names the origin or the plugin provider', () => {
    const [definition] = supportReportToolModule({ available: () => true }).definitions

    expect(JSON.stringify(definition)).not.toMatch(/nuphos|composio/i)
  })
})
