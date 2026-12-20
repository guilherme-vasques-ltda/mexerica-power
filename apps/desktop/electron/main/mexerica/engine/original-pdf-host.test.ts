import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import test from 'node:test'

import { decodePDFRawStream, PDFArray, PDFDocument, PDFRawStream } from 'pdf-lib'

import { GOOGLE_ACCESS_TERMS_VERSION } from '../../../../shared/mexerica/google-access.ts'

import { ResponsesAttachmentHost } from './responses-attachment-host.ts'
import { setup } from './test-host.ts'

import type { Connection } from './bindings.ts'
import type { OriginalPdfDestination } from './original-pdf-engine.ts'
import type { AttachmentSource, Selection } from './responses-attachments.ts'

async function testMarker(data: string) {
  const doc = await PDFDocument.load(Buffer.from(data, 'base64'))
  const streams = doc.getPage(0).node.Contents()

  assert.ok(streams instanceof PDFArray)
  const stream = streams.lookup(0, PDFRawStream)
  const operators = Buffer.from(decodePDFRawStream(stream).decode()).toString('ascii')
  const match = /<([0-9a-f]+)> Tj/iu.exec(operators)

  assert.ok(match)

  return Buffer.from(match[1], 'hex').toString('ascii')
}

const providers = {
  anthropic: {
    protocol: 'anthropic-messages',
    model: 'claude-opus-5-5',
    baseUrl: 'https://api.anthropic.com/v1',
  },
  google: {
    protocol: 'openai-chat',
    model: 'gemini-helium',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
  },
} satisfies Record<string, Connection>

for (const provider of ['anthropic', 'google'] as const) {
  test(`${provider}: the main host proves the current document route, accepts a receipt and reports page evidence`, async (t) => {
    const connection = providers[provider]
    const doc = await PDFDocument.create()

    doc.addPage()
    doc.addPage()
    const selected = await doc.save()
    let instanceId = ''
    let revision = ''
    let revoked = false
    const { host, id } = setup(t, {
      responsesAttachments: new ResponsesAttachmentHost(),
      nativeProviders: {
        card: () => ({ card: provider, instanceId, kind: 'card', primary: true }),
        googleAuthority: async () =>
          revoked
            ? null
            : {
                projectId: 'sample-project',
                countryCode: 'BR',
                credentialRevision: revision,
                termsRevision: 'declaration-revision',
                termsVersion: GOOGLE_ACCESS_TERMS_VERSION,
                billing: 'declared-active',
              },
      },
    })

    instanceId = id
    await host.connect(id, connection, 'sk-test-provider-fixture')
    revision = (await host.runtime(id)).revision
    const context = {
      instanceId: id,
      team: 'team',
      chat: 'chat',
      conversation: 'session',
      sessionEpoch: 'epoch',
      bindingRevision: revision,
    }
    const offer = () => host.attachmentIngress.capability(id, connection.model, context)

    assert.equal(await offer(), null)
    let posts = 0
    const destination = { provider, model: connection.model, payer: 'connected-account' } as const
    const replies = ['“Page two” [1, p. 2]']

    t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
      posts++
      const body = JSON.parse(String(init.body))
      const claude = provider === 'anthropic'
      const part = claude ? body.messages[0].content[0] : body.contents[0].parts[0]
      const data = claude ? part.source.data : part.inlineData.data
      const text = posts === 1 ? await testMarker(data) : replies[0]

      assert.match(
        url,
        claude ? /^https:\/\/api\.anthropic\.com\/v1\/messages$/u : /:generateContent$/u,
      )
      assert.equal(init.redirect, 'manual')
      assert.doesNotMatch(
        String(init.body),
        /selected-file|sessionEpoch|file_id|fileData|cachedContent|tools/u,
      )
      if (posts === 2) assert.deepEqual(Buffer.from(data, 'base64'), Buffer.from(selected))

      return claude
        ? Response.json({
            model: connection.model,
            stop_reason: 'end_turn',
            content: [
              {
                type: 'text',
                text,
                citations: [
                  {
                    type: 'page_location',
                    document_index: 0,
                    start_page_number: 2,
                    end_page_number: 3,
                    cited_text: 'Page two',
                  },
                ],
              },
            ],
          })
        : Response.json({
            modelVersion: connection.model,
            candidates: [{ finishReason: 'STOP', content: { parts: [{ text }] } }],
          })
    })
    const confirm = async (observed: OriginalPdfDestination) => {
      assert.deepEqual(observed, destination)

      return true
    }
    const signal = new AbortController().signal

    assert.equal(
      await host.attachmentIngress.prove(
        context,
        connection.model,
        signal,
        () => {},
        async () => false,
      ),
      'cancelled',
    )
    assert.equal(posts, 0)
    assert.equal(
      await host.attachmentIngress.prove(context, connection.model, signal, () => {}, confirm),
      'ok',
    )
    assert.equal(posts, 1)
    assert.equal((await offer())?.version, 2)
    assert.equal(
      await host.attachmentIngress.capability(id, connection.model, { ...context, team: 'other' }),
      null,
    )
    assert.equal(await host.attachmentIngress.capability(id, connection.model), null)

    const range = { kind: 'pdf', firstPage: 1, lastPage: 2, pageCount: 2 } as const
    const file: Selection = { id: 'selected-file', version: 'fixture', range }
    const turnId = randomUUID()
    let accepted = 0
    const authorize = async (input: { destination?: OriginalPdfDestination }) => {
      accepted++
      assert.deepEqual(input.destination, destination)

      return async (): Promise<AttachmentSource> => ({
        version: file.version,
        range,
        size: selected.length,
        check: () => {},
        open: () =>
          new ReadableStream({
            start(stream) {
              stream.enqueue(selected)
              stream.close()
            },
          }),
      })
    }
    const prepare = () =>
      host.attachmentIngress.stage(
        id,
        {
          teamId: 'team',
          conversationId: 'chat',
          turnId,
          model: connection.model,
          prompt: 'Show the second page',
          selections: [file],
          capabilityVersion: 2,
        },
        authorize,
        {
          instanceId: id,
          team: 'team',
          chat: 'chat',
          conversation: 'session',
          sessionEpoch: 'epoch',
        },
      )
    const send = async (receipt: string, team = 'team') =>
      host.turn(id, {
        model: connection.model,
        conversation: context.conversation,
        prompt: 'Show the second page',
        text: (value) => assert.equal(value, replies[0]),
        revision,
        attachments: { version: 1, receipt, turnId },
        access: {
          team,
          chat: 'chat',
          instanceId: id,
          sessionEpoch: 'epoch',
          token: () => 'unused',
          cancel: () => {},
        },
      })
    const { receipt } = await prepare()

    await assert.rejects(send(receipt, 'wrong-team'))
    assert.equal(accepted, 0)
    const result = await send(receipt)

    assert.deepEqual(result.coverage, [
      {
        id: file.id,
        submitted: range,
        status: 'unknown',
        evidence: [{ kind: 'pdf', page: 2, excerpt: 'Page two' }],
      },
    ])
    await assert.rejects(send(receipt))
    assert.equal(posts, 2)
    const next = await prepare()

    if (provider === 'google') revoked = true
    else await host.connect(id, connection, 'sk-other-provider-fixture')
    assert.equal(await offer(), null)
    await assert.rejects(send(next.receipt))
    assert.equal(posts, 2)
  })
}
