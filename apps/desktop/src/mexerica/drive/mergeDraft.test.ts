import assert from 'node:assert/strict'
import { test } from 'node:test'

import { mergeDraft, offerJoin } from './mergeDraft.ts'

const doc = (content: string) => ({ title: 'Title', folder: '', template: false, content })
const join = (base: string, mine: string, theirs: string) =>
  mergeDraft(doc(base), doc(mine), doc(theirs))
const joined = (base: string, mine: string, theirs: string) =>
  join(base, mine, theirs).merged?.content
const clashes = (base: string, mine: string, theirs: string) => {
  const result = join(base, mine, theirs)

  assert.ok(result.conflicts, JSON.stringify(result.merged))

  return result.conflicts
}

test('joins edits of different blocks and list items', () => {
  assert.equal(joined('a\n\nb\n\nc\n', 'A\n\nb\n\nc\n', 'a\n\nb\n\nC\n'), 'A\n\nb\n\nC\n')
  assert.equal(joined('- a\n- b\n', '- A\n- b\n', '- a\n- B\n'), '- A\n- B\n')
  assert.equal(joined('- a\n- b\n', '- A\n- b\n', '- a\n- new\n- b\n'), '- A\n- new\n- b\n')
})

test('applies the same change once', () => {
  assert.equal(joined('a\n\nb\n\nc', 'A\n\nb\n\nc', 'A\n\nb\n\nC'), 'A\n\nb\n\nC')
  assert.equal(joined('a', 'a\n\nx', 'a\n\nx'), 'a\n\nx')
})

test('reports the part both changed, with each text', () => {
  assert.deepEqual(clashes('a\n\nb', 'a\n\nmine', 'a\n\ntheirs'), [
    { field: 'content', base: 'b', mine: 'mine', theirs: 'theirs' },
  ])
})

test('tables and fences are one piece', () => {
  const table = (a: string, b: string) => `| k | v |\n| - | - |\n| ${a} | 1 |\n| ${b} | 2 |`
  const base = `${table('a', 'b')}\n\ntext`

  assert.equal(
    joined(base, `${table('A', 'b')}\n\ntext`, `${table('a', 'b')}\n\nTEXT`),
    `${table('A', 'b')}\n\nTEXT`,
  )
  clashes(base, `${table('A', 'b')}\n\ntext`, `${table('a', 'B')}\n\ntext`)
  clashes('```\na\n\nb\n\nc\n```', '```\nA\n\nb\n\nc\n```', '```\na\n\nb\n\nC\n```')
})

test('a deletion that touches a change, and two insertions at one place, conflict', () => {
  assert.equal(clashes('- a\n- b\n- c', '- b\n- c', '- a\n- B\n- c').length, 1)
  assert.equal(clashes('- a\n- b', '- a\n- x\n- b', '- a\n- y\n- b').length, 1)
})

test('a block moved or added by both at different places is never repeated', () => {
  assert.ok(clashes('a\n\nb\n\nc\n\nd', 'b\n\na\n\nc\n\nd', 'b\n\nc\n\na\n\nd').length)
  clashes('a\n\nb\n\nc', 'x\n\na\n\nb\n\nc', 'a\n\nb\n\nc\n\nx')
  // Moved by one and deleted by the other.
  clashes('a\n\nb\n\nc\n\nd', 'b\n\nc\n\na\n\nd', 'b\n\nc\n\nd')
})

test('never glues a block to the one before it', () => {
  assert.equal(joined('a\n\nb', 'x\n\na\n\nb', 'a\n\nB'), 'x\n\na\n\nB')
  // A paragraph added under a line that the other turned into a table would become a row.
  clashes('h\n\ntext', 'h\nrow\n\ntext', '| a |\n| - |\n\ntext')
  // An open fence would swallow what comes after it.
  clashes('a\n\nb\n\nc', '```\n\nb\n\nc', 'a\n\nb\n\nC')
})

test('compares line breaks as the text field writes them', () => {
  assert.equal(joined('a\r\nb\r\n\r\nc', 'a\nb\n\nC', 'A\r\nb\r\n\r\nc'), 'A\nb\n\nC')
})

test('over the alignment budget the whole text conflicts', () => {
  const text = (mark: string) =>
    Array.from({ length: 2100 }, (_, i) => `${mark}${String(i)}`).join('\n\n')

  assert.equal(clashes(text('a'), text('b'), text('c'))[0]?.base, text('a'))
})

test('title, folder and template are picked three ways', () => {
  const base = doc('a')

  assert.deepEqual(
    mergeDraft(base, { ...base, title: 'Mine' }, { ...base, folder: 'f', template: true }).merged,
    { title: 'Mine', folder: 'f', template: true, content: 'a' },
  )
  assert.deepEqual(
    mergeDraft(base, { ...base, title: 'Mine' }, { ...base, title: 'Theirs' }).conflicts,
    [{ field: 'title', base: 'Title', mine: 'Mine', theirs: 'Theirs' }],
  )
})

test('joining is offered only for an editable personal document that changed, within limits', () => {
  const base = doc('a\n\nb')
  const head = { ...doc('a\n\nB'), scope: 'personal' }
  const draft = doc('A\n\nb')

  assert.ok(offerJoin(base, draft, head, true)?.merged)
  assert.equal(offerJoin(undefined, draft, head, true), null)
  assert.equal(offerJoin(base, draft, head, false), null)
  assert.equal(offerJoin(base, draft, { ...head, scope: 'team' }, true), null)
  assert.equal(offerJoin(base, draft, { ...base, scope: 'personal' }, true), null)
  const long = 'x'.repeat(130_000)

  assert.equal(
    offerJoin(base, doc(`${long}\n\nb`), { ...doc(`a\n\n${long}y`), scope: 'personal' }, true),
    null,
  )
})

test('random edits: every changed line survives or a conflict is reported', () => {
  let seed = 1307
  let next = 0
  let merges = 0
  let refused = 0
  const random = (limit: number) => {
    seed = (seed * 48271) % 2147483647

    return seed % limit
  }
  const line = () => {
    const id = String(next++)

    return [`p${id}`, `- i${id}`, `# h${id}`, `| ${id} |\n| - |`, `\`\`\`\nf${id}\n\`\`\``][
      random(5)
    ]!
  }
  const write = (blocks: string[][]) =>
    blocks
      .map(([sep, text]) => sep! + text!)
      .join('')
      .trimStart()
  const change = (blocks: string[][]) => {
    const copy = blocks.map((block) => [...block])

    for (let edits = 1 + random(3); edits > 0; edits--) {
      const at = random(copy.length + 1)
      const sep = ['\n', '\n\n'][random(2)]!
      const kind = random(4)

      if (kind === 0 || !copy[at]) copy.splice(at, 0, [sep, line()])
      else if (kind === 1) copy.splice(at, 1)
      else if (kind === 2) copy[at] = [copy[at]![0]!, line()]
      else copy.splice(random(copy.length), 0, ...copy.splice(at, 1))
    }

    return copy
  }

  for (let run = 0; run < 5000; run++) {
    const blocks = Array.from({ length: 2 + random(7) }, () => [['\n', '\n\n'][random(2)]!, line()])
    const base = write(blocks)
    const mine = write(change(blocks))
    const theirs = write(change(blocks))
    const result = join(base, mine, theirs)

    if (!result.merged) {
      refused++
      continue
    }
    merges++
    const old = new Set(base.split('\n'))
    const out = result.merged.content.split('\n')

    for (const side of [mine, theirs])
      for (const changed of side.split('\n'))
        if (/\d/.test(changed) && !old.has(changed))
          assert.equal(
            out.filter((item) => item === changed).length,
            1,
            JSON.stringify({ base, mine, theirs, out: result.merged.content }),
          )
  }
  assert.ok(merges > 500 && refused > 500, `${String(merges)} ${String(refused)}`)
})
