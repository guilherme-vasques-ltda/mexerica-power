// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { shownWhole } from './document-text.ts'
import { createDriverWindowObserver } from './driver-window.ts'
import { windowView } from './window-view.ts'
import type { SkybergaGrant } from '../../../../../../packages/skyberga/src/v1.3.ts'

const field = { role: 'AXTextField', title: 'City', value: 'Recife' }
const target = { appPid: 3, windowId: 4 }
const grant = { sessionId: 's', mode: 'act' } as SkybergaGrant

async function read(elements: object[], readFields = true, browser = false) {
  const snapshot = await createDriverWindowObserver(
    async () => ({
      pid: 3,
      window_id: 4,
      snapshot_id: 's',
      total_element_count: elements.length,
      elements: elements.map((node, i) => ({
        depth: 0,
        element_index: i,
        frame: { x: 10, y: 20, w: 180, h: 50 },
        ...node,
      })),
    }),
    () => ({
      appName: browser ? 'Safari' : 'TextEdit',
      windowTitle: 'Delivery',
      frontmost: true,
      surfaceIdentity: 'front',
      displayId: 'main',
      scale: 1,
      windowFrame: { x: 0, y: 0, width: 400, height: 400 },
      site: browser ? 'https://example.test' : null,
    }),
  )({ grant, target, readFields }, new AbortController().signal)

  assert.ok(snapshot)

  return windowView(snapshot).controls
}

test('only a requested screen reading includes the text, without changing the target name', async () => {
  assert.deepEqual(await read([field], false), [{ role: field.role, label: field.title }])
  assert.deepEqual(await read([field]), [
    { role: field.role, label: field.title, text: field.value },
  ])
  const document = { role: 'AXTextArea', label: 'New address: Elm Street 42\nBoxes: 2' }

  assert.deepEqual(await read([document]), [
    { role: document.role, label: '', text: 'New address: Elm Street 42\nBoxes: 2' },
  ])
})

test('sensitive, disabled and off-window values and the browser address stay out', async () => {
  const hidden = [
    { subrole: 'AXSecureTextField' },
    { title: 'Password' },
    { label: 'Password' },
    { placeholder: 'Verification code' },
    { title: 'Vault' },
    { title: 'Card number' },
    { enabled: false },
    { frame: { x: 900, y: 900, w: 100, h: 30 } },
  ].map((extra) => ({ ...field, ...extra }))

  assert.doesNotMatch(JSON.stringify(await read(hidden)), /Recife/)
  assert.doesNotMatch(JSON.stringify(await read([field], false, true)), /Recife/)
  assert.doesNotMatch(JSON.stringify(await read([field], true, true)), /Recife/)
  assert.match(
    JSON.stringify(await read([{ ...field, in_web_content: true }], true, true)),
    /Recife/,
  )
  assert.doesNotMatch(
    JSON.stringify(
      await read([{ role: 'AXSecureTextField' }, { ...field, depth: 1, parent_index: 0 }]),
    ),
    /Recife/,
  )
})

test('document previews mask personal numbers and leave secrets out', async () => {
  const controls = await read([
    { role: 'AXTextArea', value: 'Call 1112223333 at noon' },
    { role: 'AXTextArea', value: 'my password is not for sharing' },
  ])

  assert.match(JSON.stringify(controls), /Call \[redacted\]/)
  assert.doesNotMatch(JSON.stringify(controls), /1112223333|not for sharing/)
})

test('each line of a document is told apart, and covering what is private comes first', async () => {
  const shown = async (value: string) => (await read([{ role: 'AXTextArea', value }]))[0]?.text

  assert.equal(await shown('8h15\nCorredor\n8h50\n'), '8h15\nCorredor\n8h50\n')
  assert.equal(
    await shown('  first line\r\n\r\nsecond line  \r\n'),
    '  first line\n\nsecond line  \n',
  )
  assert.doesNotMatch((await shown('\uFEFFfirst line\n\t'))!, /[\uFEFF\t]/u)
  assert.equal(await shown('Blue  door\r\n\r\nRed\u2028Green'), 'Blue  door\n\nRed\nGreen')
  assert.equal(await shown('Ana\nCall 1112223333\nBia'), 'Ana\nCall [redacted]\nBia')
  // A number that goes on in the next line is still covered whole, here with no line break.
  assert.doesNotMatch((await shown('Call 111 222\n3333 at noon'))!, /\d/u)
  assert.doesNotMatch((await shown('The token:\nblue42 is new'))!, /blue42/u)

  const long = (await shown(Array.from({ length: 40 }, (_, at) => `line ${at}`).join('\n')))!

  assert.ok(long.startsWith('line 0\nline 1\n'))
  assert.ok(long.length <= 160)
})

test('the date of a document is read', async () => {
  const value = 'Entrega: 2027-01-02\nVisita: 02/01/2027 às 14:30\nLigar 1112223333'

  assert.equal(
    (await read([{ role: 'AXTextArea', value }]))[0]?.text,
    'Entrega: 2027-01-02\nVisita: 02/01/2027 às 14:30\nLigar [redacted]',
  )
})

test('the day of birth in a field stays covered by the name of the field', async () => {
  const value = '02/01/1990'

  for (const named of [{ title: 'Nascimento' }, { placeholder: 'Date of birth' }])
    assert.equal((await read([{ role: 'AXTextField', value, ...named }]))[0]?.text, '[redacted]')
  const people = 'Ana: 02/01/1990\nBia: 03/01/1991\n\nRui: 04/01/1992'
  const [list] = await read([{ role: 'AXTextArea', title: 'Datas de nascimento', value: people }])

  assert.equal(list?.text, 'Ana: [redacted]\nBia: [redacted]\n\nRui: [redacted]')
  const [secret] = await read([
    { role: 'AXTextArea', title: 'Anotação', value: 'Loja\nSenha do Wi-Fi: 02/01/1990' },
  ])

  assert.doesNotMatch(secret?.text ?? '', /1990/u)
  const [field] = await read([{ role: 'AXTextField', title: 'Entrega', value: '02/01/2027' }])

  assert.equal(field?.text, '02/01/2027')
})

test('a text counts as shown whole only when its end reaches the AI', async () => {
  const end = ' fim'
  const shown = async (value: string) =>
    !!(await read([{ role: 'AXTextArea', value }]))[0]?.text?.endsWith(end)
  const texts = [
    'Reunião às 10h na sala 3' + end,
    'pão com café '.repeat(13) + end,
    // Short as written, and cut once each address is covered.
    'a@b.co '.repeat(17) + end,
    // Long as written, and short once the address is covered.
    'Veja https://lab.test/' + 'abc/'.repeat(60) + end,
  ]

  assert.deepEqual(texts.map(shownWhole), [true, false, false, true])
  assert.deepEqual(await Promise.all(texts.map(shown)), [true, false, false, true])
  assert.equal(shownWhole('https://lab.test/' + 'abc/'.repeat(600)), false)
})
