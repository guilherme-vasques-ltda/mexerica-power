// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { describe, expect, test } from 'bun:test'

import routeAccess from '@/routes/route-access.json'
import { toolModuleFromAiSdkTools } from '@/lib/claude-code-preview/preview-tools/ai-sdk-adapter'

import { ARTIFACT_MAX_CHARS, createArtifactTool } from './artifact-tool'

import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

const ctx: PreviewToolContext = { userId: 'u', teamId: 't', sessionId: 's', locale: 'en' }
const page = '<!doctype html><html><body><h1>Hi</h1></body></html>'

function artifactModule() {
  const frames: Record<string, unknown>[] = []
  const module = toolModuleFromAiSdkTools(
    { render_artifact: createArtifactTool() },
    {
      publish: (_ctx, frame) => {
        frames.push(frame)

        return Promise.resolve()
      },
    },
  )

  return { frames, call: module.handlers(ctx).render_artifact! }
}

describe('render_artifact', () => {
  test('tells the model the same CDNs the artifact frame allows, and that the rest is inline', () => {
    const description = createArtifactTool().description ?? ''

    for (const origin of [
      'https://cdn.jsdelivr.net',
      'https://unpkg.com',
      'https://cdnjs.cloudflare.com',
    ]) {
      expect(description).toContain(origin)
    }
    expect(description).toContain('must be inline')
  })

  test('the card gets the whole artifact, the agent only a short receipt', async () => {
    const { frames, call } = artifactModule()
    const input = {
      label: 'Showing the launch page',
      artifactId: 'launch-page',
      title: 'Launch page',
      kind: 'html',
      content: page,
    }

    const result = await call(input)

    expect(frames[0]).toMatchObject({
      type: 'tool-input-available',
      toolName: 'render_artifact',
      input,
    })
    expect(result.structuredContent).toEqual({
      artifactId: 'launch-page',
      title: 'Launch page',
      kind: 'html',
      characters: page.length,
      shown: 'The artifact is open beside the chat.',
    })
    expect(JSON.stringify(result)).not.toContain('<h1>')
  })

  test('rejects ids that cannot name a version line', async () => {
    const { call } = artifactModule()

    for (const artifactId of ['Launch Page', '-page', 'a'.repeat(65), '']) {
      const result = await call({
        label: 'x',
        artifactId,
        title: 'T',
        kind: 'markdown',
        content: '# T',
      })

      expect(result.isError).toBe(true)
    }
  })

  test('rejects an unknown kind, empty content and oversized content', async () => {
    const { call } = artifactModule()
    const base = { label: 'x', artifactId: 'doc', title: 'Doc' }

    expect((await call({ ...base, kind: 'react', content: 'x' })).isError).toBe(true)
    expect((await call({ ...base, kind: 'markdown', content: '' })).isError).toBe(true)
    expect(
      (await call({ ...base, kind: 'markdown', content: 'x'.repeat(ARTIFACT_MAX_CHARS + 1) }))
        .isError,
    ).toBe(true)
  })
})

describe('artifacts are never served publicly', () => {
  // route-access.test.ts fails on any served route missing from this table, so
  // an empty match here means no artifact route exists, public or otherwise.
  test('no route serves an artifact', () => {
    expect(Object.keys(routeAccess).filter((route) => /artifact/i.test(route))).toEqual([])
  })
})

test('a PDF request still delivers one versioned HTML page and no PDF upload receipt', async () => {
  const { frames, call } = artifactModule()
  const input = {
    label: 'Report',
    artifactId: 'totals',
    title: 'Totals',
    kind: 'html',
    openAsPdf: true,
    content: page,
  }

  const result = await call(input)

  expect(frames[0]).toMatchObject({ type: 'tool-input-available', input })
  expect(result.structuredContent).toMatchObject({ kind: 'html', characters: page.length })
  expect(result.structuredContent).not.toHaveProperty('drive')
  expect((await call({ ...input, openAsPdf: 'yes' })).isError).toBe(true)
})

test('an explicit comparison is passed to the private Drive save only for HTML', async () => {
  const saves: unknown[] = []
  const artifact = createArtifactTool(async (input) => {
    saves.push(input)

    return {
      botId: 'bot',
      result: 'saved',
      version: 4,
      fileId: 'four',
      proposal: { version: 2, fileId: 'two' },
    }
  })
  const call = toolModuleFromAiSdkTools(
    { render_artifact: artifact },
    {
      publish: async () => {},
    },
  ).handlers(ctx).render_artifact!
  const input = {
    label: 'Preparing another option',
    artifactId: 'page',
    title: 'Page',
    kind: 'html',
    content: page,
    compareWithVersion: 2,
  }

  const result = await call(input)

  expect(saves).toEqual([
    { artifactId: 'page', title: 'Page', content: page, compareWithVersion: 2 },
  ])
  expect(result.structuredContent).toMatchObject({
    drive: { version: 4, fileId: 'four', proposal: { version: 2, fileId: 'two' } },
  })
  await call({ ...input, kind: 'markdown' })
  expect(saves).toHaveLength(1)
})
