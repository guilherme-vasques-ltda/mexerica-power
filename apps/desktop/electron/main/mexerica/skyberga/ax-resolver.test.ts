// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { OverlayTarget } from '../../../../../../packages/skyberga/src/v1.2.ts'
import { createAxResolver } from './ax-resolver.ts'
import { sightOf } from './window-view.ts'
import type { AxSnapshot } from './ax-resolver.ts'
import { createDecisionClient, standsIn } from './decision-client.ts'
import { createDriverWindowObserver, decodeDriverAx } from './driver-window.ts'
import { placeOf, stillThere } from './window-view.ts'

const grant = {
  deviceId: 'desk',
  userId: 'alice',
  conversationId: 'chat',
  sessionId: 'session',
  generation: 1,
  mode: 'act',
} as const
const box = { x: 0, y: 0, width: 120, height: 100 }
const frame = { x: 10, y: 20, width: 30, height: 10 }
const snapshot: AxSnapshot = {
  snapshot_id: 's1',
  observedAt: performance.now(),
  pid: 31,
  window_id: 12,
  frontmost: true,
  surfaceIdentity: 'surface-private',
  windowFrame: box,
  displayId: '1',
  scale: 2,
  appName: 'Fixture',
  windowTitle: 'Title',
  nodes: [
    {
      depth: 0,
      parent_index: null,
      index: 0,
      role: 'AXWindow',
      label: 'Window',
      frame: box,
      element_token: 's1:0',
    },
    {
      depth: 1,
      parent_index: 0,
      index: 1,
      role: 'AXButton',
      label: 'Save',
      frame,
      element_token: 's1:1',
    },
    {
      depth: 1,
      parent_index: 0,
      index: 2,
      role: 'AXButton',
      label: 'Cancel',
      frame: { ...frame, x: 65 },
      element_token: 's1:2',
    },
  ],
}
const query = {
  action: 'click',
  role: 'AXButton',
  label: 'Save',
  floor: 'approval',
  requestId: 'req',
  grant,
} as const
const signal = () => new AbortController().signal
// Twenty labels the list knows, to tell apart buttons with one same name.
const words =
  'add back close copy cut delete edit export find help import menu new next open paste print quit redo undo'.split(
    ' ',
  )

test('the text or the picture inside a payment button is locked as the button', async () => {
  const resolver = createAxResolver(async () => ({ ok: false, reason: 'consent_required' }))
  const inside = (label: string, role: string) => ({
    ...snapshot,
    nodes: [
      snapshot.nodes[0]!,
      { ...snapshot.nodes[1]!, label, role },
      {
        depth: 2,
        parent_index: 1,
        index: 2,
        role: 'AXStaticText',
        label: 'R$ 50',
        frame,
        element_token: 's1:2',
      },
    ],
  })
  const lockOf = async (label: string, role: string) => {
    const found = await resolver.resolve(
      inside(label, role),
      { ...query, role: 'AXStaticText', label: 'R$ 50' },
      signal(),
    )

    assert.ok('target' in found)

    return found.target.lock
  }

  for (const role of ['AXButton', 'AXMenuButton', 'AXPopUpButton', 'AXSplitButton']) {
    assert.equal(await lockOf('Comprar agora', role), 'payment', role)
    assert.equal(await lockOf('Ver detalhes', role), null, role)
  }
})

test('a click on a group lands on the payment button at its center, and only a click', async () => {
  const resolver = createAxResolver(async () => ({ ok: false, reason: 'consent_required' }))
  const around = async (button: object, group: object = {}) => {
    const found = await resolver.resolve(
      {
        ...snapshot,
        nodes: [
          snapshot.nodes[0]!,
          {
            depth: 1,
            parent_index: 0,
            index: 1,
            role: 'AXGroup',
            label: 'Resumo',
            frame: { x: 0, y: 0, width: 100, height: 60 },
            element_token: 's1:1',
            ...group,
          },
          {
            depth: 2,
            parent_index: 1,
            index: 2,
            role: 'AXButton',
            label: 'Concluir compra',
            frame: { x: 40, y: 25, width: 20, height: 10 },
            element_token: 's1:2',
            ...button,
          },
        ],
      },
      { ...query, role: 'AXGroup', label: 'Resumo' },
      signal(),
    )

    assert.ok('target' in found)

    return [found.target.lock, found.target.clickLock]
  }

  assert.deepEqual(await around({}), [null, 'payment'])
  assert.deepEqual(await around({ label: 'Ver detalhes' }), [null, null])
  assert.deepEqual(await around({ frame: { x: 80, y: 50, width: 15, height: 8 } }), [null, null])
  for (const role of ['AXMenuButton', 'AXPopUpButton', 'AXSplitButton']) {
    assert.deepEqual(await around({ role }), [null, 'payment'], role)
    assert.deepEqual(await around({ role, label: 'Ver detalhes' }), [null, null], role)
  }
  assert.deepEqual(await around({ role: 'AXStaticText' }), [null, null])
})

test('AX chooses the clear deterministic winner locally and caps Jev at 15 tied candidates', async () => {
  let count = 0
  const resolver = createAxResolver(async (query) => {
    count++
    assert.equal(query.candidates.length, 15)

    return { ok: true, risk: 'allow', candidateId: 'c2' }
  })
  const local = await resolver.resolve(snapshot, query, signal())

  assert.ok('target' in local)
  assert.equal(local.target.token, 's1:1')
  assert.equal(count, 0)
  const ambiguous = {
    ...snapshot,
    nodes: [
      snapshot.nodes[0]!,
      ...Array.from({ length: 20 }, (_, i) => ({
        ...snapshot.nodes[1]!,
        index: i + 1,
        description: words[i]!,
        element_token: 's1:' + String(i + 1),
      })),
    ],
  }
  const picked = await resolver.resolve(ambiguous, query, signal())

  assert.ok('target' in picked)
  assert.equal(picked.target.token, 's1:2')
  assert.equal(picked.risk, 'approval')
  assert.equal(count, 1)
})

test('two recipients that read the same once covered are never picked for the person', async () => {
  const button = (index: number, label: string) => ({
    ...snapshot.nodes[1]!,
    index,
    label,
    element_token: 's1:' + String(index),
  })
  const recipients = {
    ...snapshot,
    nodes: [
      snapshot.nodes[0]!,
      button(1, 'Enviar para Ana Souza'),
      button(2, 'Enviar para Ana Lima'),
      button(3, 'Cancelar'),
    ],
  }
  const ask = { ...query, label: 'Enviar para Ana' }
  let calls = 0
  const choosing = (candidateId: string | null) =>
    createAxResolver(async ({ candidates }) => {
      calls++
      assert.deepEqual(candidates[0], { ...candidates[1], id: 'c1' })

      return { ok: true, risk: candidateId ? 'allow' : 'deny', candidateId }
    })

  for (const id of ['c1', 'c2', null]) {
    const resolver = choosing(id)

    assert.deepEqual(await resolver.resolve(recipients, ask, signal()), {
      error: 'target_ambiguous',
    })
  }
  assert.deepEqual(await choosing('c3').resolve(recipients, ask, signal()), {
    error: 'target_not_found',
  })
  assert.equal(calls, 4)
  const named = await choosing(null).resolve(
    recipients,
    { ...ask, label: 'Enviar para Ana Lima' },
    signal(),
  )

  assert.ok('target' in named)
  assert.equal(named.target.token, 's1:2')
  assert.equal(calls, 4, 'the full name is settled on this Mac')
  // The twin may be beyond the 15 candidates that are sent.
  const long = {
    ...snapshot,
    nodes: [
      snapshot.nodes[0]!,
      ...Array.from({ length: 16 }, (_, i) => ({
        ...button(i + 1, 'Enviar para Ana ' + 'abcdefghijklmnop'[i]!),
        description: words[i % 15]!,
      })),
    ],
  }

  assert.deepEqual(
    await createAxResolver(async () => ({ ok: true, risk: 'allow', candidateId: 'c1' })).resolve(
      long,
      ask,
      signal(),
    ),
    { error: 'target_ambiguous' },
  )
})

test('a request with no name takes the only field that has none', async () => {
  const field = (index: number, title?: string) => ({
    ...snapshot.nodes[1]!,
    index,
    role: 'AXTextField',
    // The driver tells the hint inside the box as its label.
    label: title ?? 'What do you want to read?',
    title,
    description: undefined,
    element_token: 's1:' + String(index),
  })
  const resolver = createAxResolver(async () => ({ ok: false, reason: 'consent_required' }))
  const choose = (...nodes: ReturnType<typeof field>[]) =>
    resolver.resolve(
      { ...snapshot, nodes: [snapshot.nodes[0]!, ...nodes] },
      { ...query, role: 'AXTextField', label: '', action: 'type_text' },
      signal(),
    )
  const found = await choose(field(1), field(2, 'smart search field'))

  assert.ok('target' in found)
  assert.equal(found.target.token, 's1:1')
  assert.ok(!('target' in (await choose(field(1), field(2)))))
})

test('an item of an open menu is found past the edge of the window', async () => {
  const { x, y, height } = snapshot.windowFrame
  const below = (role: string) => ({
    ...snapshot,
    nodes: [
      snapshot.nodes[0]!,
      {
        ...snapshot.nodes[1]!,
        role,
        label: 'Desktop',
        title: 'Desktop',
        frame: { x: x + 10, y: y + height + 20, width: 100, height: 20 },
      },
    ],
  })
  const find = (role: string) =>
    createAxResolver(async () => ({ ok: false, reason: 'consent_required' })).resolve(
      below(role),
      { ...query, role, label: 'Desktop' },
      signal(),
    )

  assert.ok('target' in (await find('AXMenuItem')))
  assert.ok(!('target' in (await find('AXButton'))))
})

test('a folder listed twice in a save window is the favorite one', async () => {
  const folders = (automation_id: string) => ({
    ...snapshot,
    nodes: [
      snapshot.nodes[0]!,
      ...[1, 2].map((index) => ({
        ...snapshot.nodes[1]!,
        index,
        role: 'AXMenuItem',
        label: 'Desktop',
        title: 'Desktop',
        automation_id,
        frame: { ...snapshot.nodes[1]!.frame!, y: snapshot.windowFrame.y + index * 24 },
        element_token: 's1:' + String(index),
      })),
    ],
  })
  const find = (automation_id: string) =>
    createAxResolver(async () => ({ ok: false, reason: 'consent_required' })).resolve(
      folders(automation_id),
      { ...query, role: 'AXMenuItem', label: 'Desktop' },
      signal(),
    )
  const found = await find('retargetFromMenuItem:')

  assert.ok('target' in found)
  assert.equal(found.target.token, 's1:2')
  assert.ok(!('target' in (await find('openRecent:'))))
})

test('a covered name in the request must be on the chosen control', async () => {
  const screen = (...nodes: { label?: string; title?: string; description?: string }[]) => ({
    ...snapshot,
    nodes: [
      snapshot.nodes[0]!,
      ...nodes.map((node, i) => ({
        ...snapshot.nodes[1]!,
        label: undefined,
        ...node,
        index: i + 1,
        element_token: 's1:' + String(i + 1),
      })),
    ],
  })
  const first = createAxResolver(async () => ({ ok: true, risk: 'allow', candidateId: 'c1' }))
  const cancel = { label: 'Cancelar' }

  for (const [label, nodes, expected] of [
    ['Enviar para Bruno', [{ label: 'Enviar para Ana Souza' }, cancel], 'target_not_found'],
    ['Enviar para bruno@a.com', [{ label: 'Enviar para ana@a.com' }, cancel], 'target_not_found'],
    ['Enviar para Ana', [{ label: 'Send to Mariana' }, cancel], 'target_not_found'],
    ['Bruno', [{ label: 'Ana' }, cancel], 'target_not_found'],
    ['Enviar para Bruno', [{ label: 'Enviar para Ana, Bruno e Caio' }, cancel], 'target_not_found'],
    ['Enviar para Bruno', [{ label: 'Excluir conversa com Bruno' }, cancel], 'target_not_found'],
    ['🎉', [{ label: '🎂' }, cancel], 'target_not_found'],
    ['Enviar para Bruno', [cancel, { label: 'Fechar' }], 'target_not_found'],
    [
      'Enviar para Ana',
      [
        { label: 'Send to Ana Souza', description: 'copy' },
        { label: 'Send to Ana Lima', description: 'paste' },
      ],
      'target_ambiguous',
    ],
    ['Enviar para Ana', [{ label: 'Send to Ana Souza' }, { label: 'Reply to Bruno' }], null],
    ['Enviar para Ana', [{ label: 'Send to “Ana” Souza…' }, cancel], null],
    ['Enviar para Ana', [{ label: '', description: 'Send to Ana' }, cancel], null],
    ['Responder', [{ label: 'Reply' }, cancel], null],
  ] as const) {
    const result = await first.resolve(screen(...nodes), { ...query, label }, signal())

    if (expected) assert.deepEqual(result, { error: expected }, label)
    else {
      assert.ok('target' in result, label + ': ' + JSON.stringify(result))
      assert.equal(result.target.token, 's1:1')
    }
  }
})

test('a part of a name does not find a button whose title or description says it deletes', async () => {
  const pick = (label: string, texts: { label: string; title?: string; description?: string }) =>
    createAxResolver(async () => {
      throw new Error('settled on this Mac')
    }).resolve(
      {
        ...snapshot,
        nodes: [snapshot.nodes[0]!, { ...snapshot.nodes[1]!, ...texts, element_token: 's1:1' }],
      },
      { ...query, label },
      signal(),
    )

  for (const [label, text, description] of [
    ['Arquivo', 'Arquivo da Ana', 'Excluir'],
    ['Ana', 'Arquivo da Ana', 'Excluir arquivo da Ana'],
    ['Foto', 'Foto der Woche', 'Foto löschen'],
  ] as const)
    for (const other of ['title', 'description'])
      assert.deepEqual(
        await pick(label, { label: text, [other]: description }),
        { error: 'target_not_found' },
        label + other,
      )
  assert.deepEqual(await pick('Arquivo', { label: 'Excluir', title: 'Arquivo da Ana' }), {
    error: 'target_not_found',
  })

  for (const [label, text, description] of [
    ['Arquivo', 'Arquivo da Ana', 'Abrir'],
    ['Ana', 'Ana Souza', 'Vou excluir o arquivo amanhã'],
    ['Lixeira', 'Abrir lixeira', 'Mostrar a lixeira'],
    ['Excluir', 'Excluir arquivo', 'Excluir'],
  ] as const)
    for (const other of ['title', 'description'])
      assert.ok(
        'target' in (await pick(label, { label: text, [other]: description })),
        label + other,
      )
  assert.ok('target' in (await pick('Lixe', { label: 'Lixeira', title: 'Lixeira' })))
})

test('a list item opens by its name whatever its preview says, and a control that acts does not', async () => {
  const pick = (role: string, label: string, text: string, description = '') =>
    createAxResolver(async () => {
      throw new Error('settled on this Mac')
    }).resolve(
      {
        ...snapshot,
        nodes: [
          snapshot.nodes[0]!,
          { ...snapshot.nodes[1]!, role, label: text, description, element_token: 's1:1' },
        ],
      },
      { ...query, role, label },
      signal(),
    )

  for (const role of ['AXRow', 'AXCell']) {
    for (const [label, text, description] of [
      ['Ana', 'Ana, vou excluir o arquivo'],
      ['Ana', 'Ana, pode mover para a lixeira'],
      ['Ana', 'Ana, pode cancelar'],
      ['Ana', 'Ana, vou excluir Ana'],
      ['Ana', 'Ana Souza', 'Excluir o arquivo'],
    ] as const)
      assert.ok('target' in (await pick(role, label, text, description)), role + text)

    for (const [label, text] of [
      ['Conta', 'Conta: excluir'],
      ['Ana', 'Excluir Ana'],
      ['Ana', 'Anabela, vou excluir o arquivo'],
      ['Ana', 'Anabela, vou excluir Ana'],
    ] as const)
      assert.deepEqual(await pick(role, label, text), { error: 'target_not_found' }, role + text)
  }

  for (const role of ['AXButton', 'AXMenuItem', 'AXLink', 'AXGroup', 'AXStaticText'])
    assert.deepEqual(
      await pick(role, 'Ana', 'Ana, vou excluir o arquivo'),
      { error: 'target_not_found' },
      role,
    )
  assert.equal(standsIn('ana')('ana, vou excluir o arquivo'), false)
  assert.equal(standsIn('ana')('ana, vou excluir o arquivo', { role: 'AXRow' }), true)
})

test('explicit requests can still match the action shown on the control', () => {
  assert.ok(standsIn('enviar')('enviar arquivo', { description: 'Enviar' }))
  assert.ok(standsIn('não salvar')('não salvar arquivo', { title: 'Não salvar' }))
  const move = 'переместить файл примера в корзину'

  assert.ok(standsIn(move)(move))
})

test('a status does not change which action a partial label names', () => {
  const save = standsIn('salvar')

  assert.ok(save('salvar arquivo', { title: 'Arquivo não salvo' }))
  assert.ok(save('salvar arquivo', { title: 'Not saved yet' }))
  assert.ok(save('salvar arquivo', { title: 'Não enviar' }))
  assert.ok(!save('salvar arquivo', { title: '💾 Não salvar arquivo' }))
  assert.ok(!standsIn('save')('save file', { title: 'Do not save' }))
  assert.ok(!standsIn('enregistrer')('enregistrer le brouillon', { title: 'Ne pas enregistrer' }))
  assert.ok(!save('salvar arquivo', { title: '保存しない' }))
  assert.ok(!standsIn('arquivo')('arquivo de teste', { description: '📤 Compartilhar arquivo' }))
})

test('compound words in a description keep their action', async () => {
  const resolver = createAxResolver(async () => {
    throw new Error('settled locally')
  })
  const pick = (description: string) =>
    resolver.resolve(
      {
        ...snapshot,
        nodes: [
          snapshot.nodes[0]!,
          { ...snapshot.nodes[1]!, label: 'Message thread', description },
        ],
      },
      { ...query, label: 'Message', floor: 'allow' },
      signal(),
    )

  assert.deepEqual(await pick('Auto-delete this message now'), { error: 'target_not_found' })
  assert.deepEqual(await pick('📁 Auto‑delete this message now'), { error: 'target_not_found' })
  assert.ok('target' in (await pick('Auto-save is on')))
})

test('a part of a name finds the button, except where a wrong click costs', async () => {
  const pick = (label: string, ...labels: string[]) =>
    createAxResolver(async () => {
      throw new Error('settled on this Mac')
    }).resolve(
      {
        ...snapshot,
        nodes: [
          snapshot.nodes[0]!,
          ...labels.map((text, i) => ({
            ...snapshot.nodes[1]!,
            label: text,
            index: i + 1,
            element_token: 's1:' + String(i + 1),
          })),
        ],
      },
      { ...query, label },
      signal(),
    )

  for (const [label, ...labels] of [
    ['Enviar para Ana', 'Enviar para Anabela', 'Cancelar'],
    ['Enviar para Ana', 'Enviar para Anabela'],
    ['Enviar para Ana', 'Enviar para Anabela', 'Enviar para Anastácia'],
    ['Ana', 'Enviar para Mariana', 'Cancelar'],
    ['Отправить Анна', 'Отправить Аннабель', 'Отмена'],
    ['ana@a.com', 'ana@a.com.br', 'Cancelar'],
    ['Enviar para ana@a.com', 'Enviar para ana@a.com.br', 'Cancelar'],
    ['souza@a.com', 'Enviar para ana.souza@a.com', 'Cancelar'],
    ['Pagar 10', 'Pagar 100', 'Pagar 10,50'],
    ['Angelo', 'Enviar para D’Angelo', 'Cancelar'],
    ['Ana', 'Enviar para Ana\u2010Maria', 'Cancelar'],
    ['Ver', 'Remover', 'Cancelar'],
    ['Да', 'Удалить', 'Отмена'],
    ['Salvar', 'Não salvar', 'Cancelar'],
    ['保存', '不保存', '取消'],
    ['保存', '保存しない', 'キャンセル'],
    ['Arquivo', 'Excluir arquivo', 'Cancelar'],
    ['Arquivo', 'Enviar arquivo', 'Cancelar'],
    ['Assinatura', 'Cancelar assinatura', 'Voltar'],
    ['Excl', 'Excluir', 'Cancelar'],
    ['Papierkorb', 'Papierkorb leeren', 'Abbrechen'],
    ['Ana', 'Ana, vou excluir o arquivo', 'Bruno'],
    ['Mover', 'Mover para a lixeira'],
    ['Mover', 'Mover para a lixeira', 'Cancelar'],
    ['Mover', 'Mover para a lixeira', 'Remover'],
    ['Lixeira', 'Esvaziar lixeira', 'Cancelar'],
    ['Переместить', 'Переместить в корзину', 'Отмена'],
    ['Отправить', 'Отправить в корзину', 'Отмена'],
    ['Выбросить', 'Выбросить в корзину', 'Отмена'],
    ['Mover', 'Mover a la basura', 'Cancelar'],
    ['移到', '移到废纸篓', '取消'],
    ['Foto', 'Foto löschen', 'Abbrechen'],
    ['Foto', 'Foto für alle löschen', 'Abbrechen'],
    ['Foto', 'Foto aus Album entfernen', 'Abbrechen'],
    ['ミュート', 'ミュート解除', 'キャンセル'],
    ['음소거', '음소거 해제', '취소'],
    ['ゴミ箱', 'ゴミ箱を空にする', 'キャンセル'],
    ['ट्रैश', 'ट्रैश खाली करें', 'वापस'],
    ['Reencaminhar para Ana', 'Reencaminhar para Anabela', 'Cancelar'],
    ['Conta', 'Encerrar conta', 'Voltar'],
    ['Ativar', 'Desativar', 'Cancelar'],
  ] as const)
    assert.deepEqual(await pick(label, ...labels), { error: 'target_not_found' }, label)

  for (const [label, ...labels] of [
    ['Enviar para Ana', 'Enviar para Ana Souza', 'Enviar para Anabela'],
    ['Enviar para Ana', 'Enviar para Ana', 'Enviar para Anabela'],
    ['Ana', 'Enviar para “Ana”.', 'Cancelar'],
    ['Download', 'Downloads', 'Cancelar'],
    ['Arquivo', 'Abrir arquivo', 'Excluir arquivo'],
    ['Config', 'Configurações', 'Cancelar'],
    ['Relat', 'Relatórios mensais', 'Cancelar'],
    ['Navegador', 'Abrir no navegador', 'Cancelar'],
    ['Options', 'Plus d’options', 'Annuler'],
    ['Instaluj', 'Zainstaluj', 'Anuluj'],
    ['Excluir', 'Excluir conversa', 'Cancelar'],
    ['Canc', 'Cancelar', 'Voltar'],
    ['Ana', 'Ana, vou enviar o arquivo', 'Bruno'],
    ['Lixeira', 'Abrir lixeira', 'Cancelar'],
    ['Lixe', 'Lixeira', 'Cancelar'],
    ['Excluir', 'Excluir e mover para a lixeira', 'Cancelar'],
    ['Lixeira', 'Mover para a lixeira', 'Cancelar'],
    ['Добавить', 'Добавить в корзину', 'Отмена'],
    ['Não salvar', 'Não salvar alterações', 'Cancelar'],
    ['Download', '↓ Download…', 'Cancelar'],
    ['Ana', 'Anaさんに送信', 'キャンセル'],
    ['佐藤', '佐藤さんに送信', 'キャンセル'],
    ['안나', '안나에게 보내기', '취소'],
    ['สมชาย', 'ส่งถึงสมชายวันนี้', 'ยกเลิก'],
    ['李明', '发送给李明华', '取消'],
  ] as const) {
    const result = await pick(label, ...labels)

    assert.ok('target' in result, label + ': ' + JSON.stringify(result))
    assert.equal(result.target.token, 's1:1')
  }
})

test('pointing picks the deepest element, abstains on overlaps and does not resolve secure fields', () => {
  const resolver = createAxResolver(async () => {
    throw new Error('pointing is local')
  })

  assert.equal(resolver.point(snapshot, { x: 12, y: 22 })?.token, 's1:1')
  const overlap = {
    ...snapshot,
    nodes: [...snapshot.nodes, { ...snapshot.nodes[1]!, index: 3, element_token: 's1:3' }],
  }

  assert.equal(resolver.point(overlap, { x: 12, y: 22 }), null)
  const secure = {
    ...snapshot,
    nodes: [...snapshot.nodes, { ...snapshot.nodes[1]!, index: 3, role: 'AXSecureTextField' }],
  }

  assert.equal(resolver.point(secure, { x: 12, y: 22 }), null)
})

test('B4 requires a new token and denies a raw semantic change hidden by the same redaction', () => {
  const resolver = createAxResolver(async () => {
    throw new Error('B4 is local')
  })
  const first = resolver.point(snapshot, { x: 12, y: 22 })

  assert.ok(first)
  const next = {
    ...snapshot,
    snapshot_id: 's2',
    nodes: snapshot.nodes.map((node) => ({ ...node, element_token: 's2:' + node.index })),
  }

  assert.equal(resolver.reobserve(next, first)?.token, 's2:1')
  assert.equal(resolver.reobserve(snapshot, first), null)
  const changed = {
    ...next,
    nodes: next.nodes.map((node) =>
      node.index === 1 ? { ...node, label: 'Email person@example.test' } : node,
    ),
  }

  assert.equal(resolver.reobserve(changed, first), null)
})

test('structured cua-driver snapshots project frames and tokens without values, selections or observations', () => {
  const target = { appPid: 31, windowId: 12 } as OverlayTarget
  const payload = {
    pid: 31,
    window_id: 12,
    snapshot_id: 's1',
    total_element_count: 2,
    observations: [{ role: 'AXStaticText', value: 'document text' }],
    elements: [
      {
        element_index: 0,
        role: 'AXWindow',
        depth: 0,
        element_token: 's1:0',
        frame: { x: 0, y: 0, w: 120, h: 100 },
      },
      {
        element_index: 1,
        role: 'AXTextField',
        subrole: 'AXSecureTextField',
        depth: 1,
        parent_index: 0,
        element_token: 's1:1',
        frame: { x: 10, y: 20, w: 30, h: 10 },
        value: 'password secret',
        label: 'private label',
        selected_text: 'private selection',
      },
    ],
  }
  const { frontmost, displayId, scale, windowFrame, appName, windowTitle, surfaceIdentity } =
    snapshot
  const meta = { frontmost, displayId, scale, windowFrame, appName, windowTitle, surfaceIdentity }
  const read = decodeDriverAx({ structuredContent: payload }, target, meta, snapshot.observedAt)

  assert.ok(read)
  assert.equal(read.nodes[1]?.role, 'AXSecureTextField')
  assert.deepEqual(read.nodes[1]?.frame, frame)
  assert.doesNotMatch(JSON.stringify(read), /private |password |document text|s1:1/)
  assert.equal(
    decodeDriverAx({ ...payload, window_id: 99 }, target, meta, snapshot.observedAt),
    null,
  )
})

test('an icon of the desktop held by nothing stays out of a Finder window, which is still read', () => {
  const target = { appPid: snapshot.pid, windowId: snapshot.window_id }
  const { frontmost, displayId, scale, windowFrame, appName, windowTitle, surfaceIdentity } =
    snapshot
  const meta = { frontmost, displayId, scale, windowFrame, appName, windowTitle, surfaceIdentity }
  const at = { x: 0, y: 0, w: 10, h: 10 }
  const read = (...loose: object[]) => {
    const elements = [
      { element_index: 0, role: 'AXWindow', depth: 0, frame: at },
      { element_index: 1, role: 'AXButton', depth: 1, parent_index: 0, label: 'Back', frame: at },
      ...loose,
    ]
    const payload = {
      pid: target.appPid,
      window_id: target.windowId,
      snapshot_id: 's1',
      total_element_count: elements.length,
      elements,
    }

    return decodeDriverAx(payload, target, meta, snapshot.observedAt)?.nodes.map(
      ({ index }) => index,
    )
  }
  const icon = { element_index: 2, role: 'AXImage', depth: 2, label: 'note.txt', frame: at }
  const inside = { element_index: 3, role: 'AXTextField', depth: 3, parent_index: 2, frame: at }

  assert.deepEqual(read(icon, inside), [0, 1])
  assert.equal(read({ ...icon, role: 'AXSecureTextField' }), undefined)
  assert.equal(read(icon, { ...inside, subrole: 'AXSecureTextField' }), undefined)
})

test('C.1 Cloud and BYOK export functional labels and suppress Unicode names, emails, addresses and dates', async () => {
  let cloud = 0
  let byok = 0
  let source: 'cloud' | 'byok' = 'cloud'
  let active = true
  const check = (body: string) => {
    assert.doesNotMatch(
      body,
      /alice@|4111|private-secret|my-document|selected text|AXSecureTextField|s1:99|João|D’Ávila|Lúcia|müller|exémplo|Rua|Amanhã|Depósito|1990|٠٣|29\/02|reunião secreta/u,
    )
    assert.match(body, /\[redacted\]/)
    const wire = JSON.parse(body)
    const state = wire.state ?? wire

    assert.deepEqual(
      state.candidates.map((c: { label: string }) => c.label),
      ['[redacted]', 'salvar como'],
    )
    assert.equal(state.label, '[redacted]')
  }
  const decide = createDecisionClient({
    current: () => active,
    settings: () => ({ source, consent: true, availability: 'available' }),
    keychain: {
      get: async (account) => {
        assert.equal(account, 'TYPESAFE_API_KEY')

        return 'fixture-key'
      },
    },
    cloud: async (body) => {
      cloud++
      check(body)

      return Response.json({
        source: 'cloud',
        status: 'decided',
        risk: 'allow',
        confidence: 1,
        candidateId: 'c1',
        requestId: 'req',
        generation: grant.generation,
        sessionId: grant.sessionId,
      })
    },
    fetch: async (url, options) => {
      byok++
      assert.equal(url, 'https://api.typesafe.ai/v1/systemone')
      assert.equal(new Headers(options?.headers).get('authorization'), 'Bearer fixture-key')
      check(String(options?.body))
      const request = JSON.parse(String(options?.body))

      assert.equal(request.model, 'jev-1.16.0')
      assert.equal(request.questions.must_abstain.type, 'noul')
      assert.equal(request.grant, undefined)

      return Response.json({
        model: 'jev-1.16.0',
        answers: {
          candidate: { choice: 'c2', type: 'choice', confidence: 0.9 },
          must_abstain: { type: 'noul', noul: 0.05 },
          needs_approval: { type: 'noul', noul: 0.1 },
        },
      })
    },
  })
  const candidate = {
    id: 'c1',
    role: 'AXButton',
    label: 'João D’Ávila',
    description: 'Rua Depósito, 46, Amanhã. Nascimento 29/02/1990',
    title: 'Lúcia müller@exémplo.pt password=private-secret',
  }
  const request = {
    ...query,
    label: 'Lúcia müller@exémplo.pt ٠٣/٠٤/١٩٩٠',
    candidates: [
      { ...candidate, value: 'my-document', selectedText: 'selected text', token: 's1:99' },
      {
        ...candidate,
        id: 'c2',
        label: 'Salvar como',
        description: 'reunião secreta',
        title: '4111-1111-1111-1111',
      },
      { ...candidate, id: 'c3', role: 'AXSecureTextField' },
    ],
  }

  assert.deepEqual(await decide(request, signal()), {
    ok: true,
    candidateId: 'c1',
    risk: 'approval',
  })
  source = 'byok'
  assert.deepEqual(await decide(request, signal()), {
    ok: true,
    candidateId: 'c2',
    risk: 'approval',
  })
  assert.deepEqual([cloud, byok], [1, 1])
  active = false
  assert.deepEqual(await decide(request, signal()), { ok: false, reason: 'offline' })
})

test('BYOK invalid key never falls back, after-generation replies never apply', async () => {
  let active = true
  const candidate = { id: 'c1', role: 'AXButton', label: 'Save', description: '', title: '' }
  const request = { ...query, candidates: [candidate, { ...candidate, id: 'c2' }] }
  const byok = createDecisionClient({
    current: () => active,
    settings: () => ({ source: 'byok', consent: true, availability: 'available' }),
    keychain: { get: async () => 'fixture' },
    cloud: async () => {
      throw new Error('cloud fallback')
    },
    fetch: async () => new Response(null, { status: 401 }),
  })

  assert.deepEqual(await byok(request, signal()), { ok: false, reason: 'invalid_key' })
  const cloud = createDecisionClient({
    current: () => active,
    settings: () => ({ source: 'cloud', consent: true, availability: 'available' }),
    keychain: {
      get: async () => {
        throw new Error('BYOK fallback')
      },
    },
    cloud: async () => {
      active = false

      return Response.json({})
    },
  })

  assert.deepEqual(await cloud(request, signal()), { ok: false, reason: 'offline' })
})

test('C.1 reobservation compares the complete description and the private surface identity', () => {
  const resolver = createAxResolver(async () => {
    throw new Error('pointing is local')
  })
  const original = {
    ...snapshot,
    nodes: snapshot.nodes.map((node) =>
      node.index === 1 ? { ...node, description: 'x'.repeat(2048) + 'original' } : node,
    ),
  }
  const picked = resolver.point(original, { x: 12, y: 22 })

  assert.ok(picked)
  assert.doesNotMatch(JSON.stringify(picked.target), /surface-private|original/)
  const fresh = {
    ...original,
    snapshot_id: 's2',
    nodes: original.nodes.map((node) => ({ ...node, element_token: 's2:' + String(node.index) })),
  }

  assert.equal(resolver.reobserve(fresh, picked)?.token, 's2:1')
  assert.equal(resolver.reobserve({ ...fresh, surfaceIdentity: 'other-surface' }, picked), null)
  assert.equal(resolver.reobserve({ ...fresh, surfaceIdentity: '' }, picked), null)
  assert.equal(
    resolver.reobserve(
      {
        ...fresh,
        nodes: fresh.nodes.map((node) =>
          node.index === 1 ? { ...node, description: 'x'.repeat(2048) + 'changed' } : node,
        ),
      },
      picked,
    ),
    null,
  )
})

test('C.1 decoder requires a trusted surface and rejects an identity change inside a driver read', async () => {
  const target = { appPid: 31, windowId: 12 } as OverlayTarget
  const intent = { target, grant } as Parameters<ReturnType<typeof createDriverWindowObserver>>[0]
  const payload = {
    pid: 31,
    window_id: 12,
    snapshot_id: 'fresh',
    elements: [],
    total_element_count: 0,
  }
  let reads = 0
  const metadata = { ...snapshot, surfaceIdentity: '' }
  const observer = createDriverWindowObserver(
    async () => {
      reads++
      if (reads === 2) metadata.surfaceIdentity = 'switched-while-reading'

      return payload
    },
    () => metadata,
  )

  assert.equal(await observer(intent, signal()), null)
  assert.equal(reads, 0)
  metadata.surfaceIdentity = 'trusted-window'
  assert.equal((await observer(intent, signal()))?.surfaceIdentity, 'trusted-window')
  assert.equal(await observer(intent, signal()), null)
})

test('an identical title at a different origin is not the same reading or dispatch', async () => {
  const target = { appPid: 31, windowId: 12 }
  const site = 'https://lab.test'
  const metadata = { ...snapshot, site }
  const current = { windowId: snapshot.window_id, windowTitle: snapshot.windowTitle, pages: [site] }
  const elsewhere = { ...snapshot, site: 'https://other.test' }
  const observer = createDriverWindowObserver(
    async () => {
      metadata.site = elsewhere.site

      return { pid: 31, window_id: 12, snapshot_id: 'fresh', elements: [], total_element_count: 0 }
    },
    () => metadata,
  )

  assert.equal(stillThere(metadata, current), true)
  assert.equal(stillThere(metadata, { ...current, pages: [] }), false)
  assert.equal(stillThere(elsewhere, current), false)
  assert.notEqual(placeOf(metadata), placeOf(elsewhere))
  assert.equal(await observer({ target, grant }, signal()), null)
})

// The driver stops at 250 elements and one second when the read does not say how far to go.
test('a window is read short until told to read it whole, with a ceiling, and no other', async () => {
  const target = { appPid: 31, windowId: 12 } as OverlayTarget
  const long = Array.from({ length: 700 }, (_, index) => ({
    element_index: index,
    depth: 0,
    role: 'AXLink',
    label: 'Item ' + index,
  }))
  const asked: Record<string, unknown>[] = []
  const observer = createDriverWindowObserver(
    async (_tool, args) => {
      asked.push(args)
      const elements = long.slice(0, (args.max_elements as number | undefined) ?? 250)

      return {
        pid: 31,
        window_id: 12,
        snapshot_id: 'long',
        elements,
        total_element_count: elements.length,
        truncated: elements.length < long.length,
      }
    },
    () => ({ ...snapshot }),
  )
  const read = async () => {
    const state = await observer({ target, grant }, signal())

    return [state?.nodes.length, state?.cut, asked.at(-1)!.max_elements, asked.at(-1)!.timeout_ms]
  }
  const short = [250, 'start', undefined, undefined]

  assert.deepEqual(await read(), short)
  observer.readWhole({ ...target, windowId: 99 })
  assert.deepEqual(await read(), short)
  observer.readWhole(target)
  // With a ceiling on both: never an open-ended read.
  assert.deepEqual(await read(), [700, undefined, 2500, 3000])
  observer.readWhole(null)
  assert.deepEqual(await read(), short)
})

// Past the ceiling the end of the page was never seen: nothing says it is as it was.
test('a reading the driver cut is told as cut, and what is around in it matches no other', async () => {
  const target = { appPid: 31, windowId: 12 } as OverlayTarget
  const elements = Array.from({ length: 450 }, (_, index) => ({
    element_index: index,
    depth: 0,
    role: 'AXLink',
    label: 'Item ' + index,
  }))
  let reads = 0
  const read = (truncated: boolean) => {
    const observer = createDriverWindowObserver(
      async () => ({
        pid: 31,
        window_id: 12,
        snapshot_id: 'read-' + String(++reads),
        elements,
        total_element_count: elements.length,
        truncated,
      }),
      () => ({ ...snapshot }),
    )

    observer.readWhole(target)

    return observer({ target, grant }, signal())
  }
  const whole = [sightOf((await read(false))!), sightOf((await read(false))!)]
  const cut = [sightOf((await read(true))!), sightOf((await read(true))!)]

  assert.equal(whole[0]!.around, whole[1]!.around)
  assert.notEqual(cut[0]!.around, cut[1]!.around)
  assert.equal(cut[0]!.screen.more, true)
  // What goes to the Agent does not grow with what is read.
  assert.equal(whole[0]!.screen.controls.length, 400)
})

test('the tab number comes with the reading, and a tab changed during it gives up', async () => {
  const target = { appPid: 31, windowId: 12 } as OverlayTarget
  const metadata = { ...snapshot, startTime: '100:0', stepTab: 'helper:1:1' }
  let during = 'helper:1:1'
  const observer = createDriverWindowObserver(
    async () => {
      metadata.stepTab = during

      return { pid: 31, window_id: 12, snapshot_id: 'fresh', elements: [], total_element_count: 0 }
    },
    () => ({ ...metadata }),
  )

  assert.equal((await observer({ target, grant }, signal()))?.tab, '100:0/helper:1:1')
  // The same page on another address is still this window, told with the address it has now.
  during = 'helper:1:2'
  assert.equal((await observer({ target, grant }, signal()))?.tab, '100:0/helper:1:2')
  during = 'helper:2:2'
  assert.equal(await observer({ target, grant }, signal()), null)
})

test('C.1 deeper overlapping elements in independent AX branches cause pointing to abstain', () => {
  const resolver = createAxResolver(async () => {
    throw new Error('pointing is local')
  })
  const deeper = {
    ...snapshot.nodes[1]!,
    index: 4,
    parent_index: 3,
    depth: 2,
    element_token: 's1:4',
  }
  const base = [
    snapshot.nodes[0]!,
    { index: 3, parent_index: 0, depth: 1, role: 'AXGroup', frame, element_token: 's1:3' },
    deeper,
  ]

  assert.equal(resolver.point({ ...snapshot, nodes: base }, { x: 12, y: 22 })?.token, 's1:4')
  assert.equal(
    resolver.point({ ...snapshot, nodes: [...base, snapshot.nodes[1]!] }, { x: 12, y: 22 }),
    null,
  )
})

for (const field of ['label', 'title', 'automation_id'] as const) {
  test('C.2 B4 rejects a change beyond character 2048 in ' + field, () => {
    const target = { appPid: snapshot.pid, windowId: snapshot.window_id } as OverlayTarget
    const resolver = createAxResolver(async () => {
      throw new Error('pointing is local')
    })
    const long = 'a'.repeat(2048)
    const decode = (id: string, suffix: string) => {
      const result = decodeDriverAx(
        {
          pid: target.appPid,
          window_id: target.windowId,
          snapshot_id: id,
          total_element_count: 1,
          elements: [
            {
              element_index: 0,
              depth: 0,
              role: 'AXButton',
              frame: { x: 10, y: 20, w: 30, h: 10 },
              element_token: id + ':0',
              [field]: long + suffix,
            },
          ],
        },
        target,
        snapshot,
        snapshot.observedAt,
      )

      assert.ok(result)

      return result
    }
    const original = resolver.point(decode('sample-1', 'original'), { x: 12, y: 22 })

    assert.ok(original)
    assert.doesNotMatch(JSON.stringify(original.target), /original|a{161}/)
    assert.equal(resolver.reobserve(decode('sample-2', 'original'), original)?.token, 'sample-2:0')
    assert.equal(resolver.reobserve(decode('sample-2', 'changed'), original), null)
  })
}

test('a control inside a web page is found when the driver leaves its silent containers out', async () => {
  const [root] = snapshot.nodes
  const page: AxSnapshot = {
    ...snapshot,
    observedAt: performance.now(),
    nodes: [
      root!,
      { depth: 3, parent_index: 0, index: 1, role: 'AXWebArea', label: 'Order', frame: box },
      {
        depth: 4,
        parent_index: 1,
        index: 2,
        role: 'AXTextField',
        label: 'Name',
        frame,
        element_token: 's1:2',
      },
    ],
  }
  const resolver = createAxResolver(async () => ({ ok: false, reason: 'offline' }))
  const name = { ...query, role: 'AXTextField', label: 'Name' }
  const found = await resolver.resolve(page, name, signal())

  assert.ok('target' in found)
  assert.deepEqual(found.target.target.semantic.hierarchy, ['AXWindow', 'AXWebArea'])

  const [, area, field] = page.nodes

  for (const nodes of [
    [root!, { ...area!, depth: 4 }, field!],
    [root!, { ...area!, parent_index: 2, depth: 4 }, { ...field!, depth: 4 }],
    [root!, { ...area!, parent_index: null }, field!],
    [root!, { ...area!, role: 'AXSecureTextField' }, field!],
  ])
    assert.ok('error' in (await resolver.resolve({ ...page, nodes }, name, signal())))
})

test('without the decision help, a name no control carries is just not there', async () => {
  const resolver = createAxResolver(async () => ({ ok: false, reason: 'consent_required' }))
  const fresh = { ...snapshot, observedAt: performance.now() }

  assert.deepEqual(await resolver.resolve(fresh, { ...query, label: 'Publish' }, signal()), {
    error: 'target_not_found',
  })
})

test('a control called by the wrong kind is found by its exact name when only one carries it', async () => {
  const resolver = createAxResolver(async () => ({ ok: false, reason: 'consent_required' }))
  const node = (index: number, role: string, label: string, parent = 0, depth = 1) => ({
    depth,
    parent_index: parent,
    index,
    role,
    label,
    frame: { ...frame, x: 10 + index },
    element_token: 's1:' + index,
  })
  const page = (...nodes: ReturnType<typeof node>[]) => ({
    ...snapshot,
    observedAt: performance.now(),
    nodes: [snapshot.nodes[0]!, ...nodes],
  })
  const find = (state: AxSnapshot, label: string, action: 'click' | 'type_text' = 'click') =>
    resolver.resolve(state, { ...query, action, label }, new AbortController().signal)
  const link = page(node(1, 'AXLink', 'Details'), node(2, 'AXStaticText', 'Details', 1, 2))
  const found = await find(link, 'details')

  assert.equal('target' in found && found.target.target.semantic.role, 'AXLink')
  assert.deepEqual(await find(link, 'Details', 'type_text'), { error: 'target_not_found' })
  assert.deepEqual(await find(link, 'Detail'), { error: 'target_not_found' })
  assert.deepEqual(
    await find(page(node(1, 'AXLink', 'Details'), node(2, 'AXCheckBox', 'Details')), 'Details'),
    { error: 'target_not_found' },
  )
})

test('a drag reads both ends again, and is dropped when either is gone', async () => {
  const resolver = createAxResolver(async () => ({ ok: false, reason: 'consent_required' }))
  const signal = new AbortController().signal
  const state = { ...snapshot, observedAt: performance.now() }
  const from = await resolver.resolve(state, query, signal)
  const to = await resolver.resolve(state, { ...query, label: 'Cancel' }, signal)

  assert.ok('target' in from && 'target' in to)
  const again = {
    ...state,
    snapshot_id: 's2',
    nodes: state.nodes.map((node) => ({ ...node, element_token: 's2:' + node.index })),
  }
  const drag = { ...from.target, drop: to.target }

  assert.equal(resolver.reobserve(again, drag)?.drop?.token, 's2:2')
  assert.equal(resolver.reobserve({ ...again, nodes: again.nodes.slice(0, 2) }, drag), null)
})

test('an item of an open menu is found where another only shown with Option shares its place', async () => {
  const resolver = createAxResolver(async () => ({ ok: false, reason: 'consent_required' }))
  const item = (index: number, label: string, y: number) => ({
    depth: 2,
    parent_index: 1,
    index,
    role: 'AXMenuItem',
    label,
    frame: { ...frame, y },
    element_token: 's1:' + index,
  })
  const nodes = [
    snapshot.nodes[0]!,
    { ...item(1, '', 20), depth: 1, parent_index: 0, role: 'AXMenu' },
    // Finder keeps two items with no name, switched off, in the place of the one that follows.
    { ...item(9, '', 20), enabled: false },
    { ...item(10, '', 20), enabled: false },
    item(2, 'Get Info', 20),
    item(3, 'Show Inspector', 20),
    item(4, 'Compress “Beach”', 30),
    item(5, 'Compress “Beach”', 30),
    item(6, 'Duplicate', 40),
    item(7, 'Duplicate Exactly', 40),
    item(8, 'Rename', 50),
  ]
  const state = { ...snapshot, observedAt: performance.now(), nodes }
  const find = (label: string) =>
    resolver.resolve(state, { ...query, role: 'AXMenuItem', label }, new AbortController().signal)
  const token = async (label: string) => {
    const found = await find(label)

    return 'target' in found ? found.target.token : null
  }

  assert.deepEqual(
    [await token('Get Info'), await token('Compress “Beach”'), await token('Duplicate')],
    ['s1:2', 's1:4', 's1:6'],
  )
  assert.equal(await token('Rename'), 's1:8')
  // What is not on the screen is not clicked.
  assert.equal(await token('Duplicate Exactly'), null)
  assert.equal(await token('Show Inspector'), null)
})

test('a choice of a list is taken from the open menu, not from the closed list', async () => {
  const resolver = createAxResolver(async () => ({ ok: false, reason: 'consent_required' }))
  const node = (
    index: number,
    parent: number,
    depth: number,
    role: string,
    label: string,
    y = 20,
  ) => ({
    depth,
    parent_index: parent,
    index,
    role,
    label,
    frame: { ...frame, y },
    element_token: 's1:' + index,
  })
  const nodes = [
    snapshot.nodes[0]!,
    node(1, 0, 1, 'AXPopUpButton', 'State'),
    node(2, 1, 2, 'AXMenuItem', 'Bahia'),
    node(3, 1, 2, 'AXMenuItem', 'Paraná'),
    node(4, 0, 1, 'AXMenu', ''),
    node(5, 4, 2, 'AXMenuItem', 'Bahia', 30),
    node(6, 4, 2, 'AXMenuItem', 'Paraná', 40),
  ]
  const state = { ...snapshot, observedAt: performance.now(), nodes }
  const item = { ...query, role: 'AXMenuItem', label: 'Paraná' }
  const found = await resolver.resolve(state, item, new AbortController().signal)

  assert.equal('target' in found && found.target.token, 's1:6')
})
