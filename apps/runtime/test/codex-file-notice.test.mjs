import assert from 'node:assert/strict'
import test from 'node:test'

import { patchCodexFileNotice } from '../image/codex-acp/file-notice.mjs'

const source = `async function notice(item, createPatchContent, recoverCorruptedDiff) {
  const patches = [];
  for (const change of item.changes) {
    const content = await createPatchContent(change);
    if (content) patches.push(content);
  }
  return patches;
}`
const notice = (code, changes, contents) =>
  new Function(`${code}; return notice`)()(
    { changes },
    async (change) => contents[change.path] ?? null,
    (diff) => diff.replace(/\n\nMoved to: .*$/, ''),
  )

test('every file of a Codex change is in its notice, with where a moved one was', async () => {
  const moved = {
    path: '/w/a.txt',
    kind: { type: 'update', move_path: '/w/b.txt' },
    diff: '@@ -1 +1 @@\n-a\n+b\n\nMoved to: /w/b.txt',
  }
  const plain = { path: '/w/c.txt', kind: { type: 'update', move_path: null }, diff: '@@ @@' }
  const shown = {
    type: 'diff',
    path: '/w/c.txt',
    oldText: 'a',
    newText: 'b',
    _meta: { kind: 'update' },
  }

  assert.deepEqual(await notice(source, [moved, plain], { '/w/c.txt': shown }), [shown])
  assert.deepEqual(
    await notice(patchCodexFileNotice(source), [moved, plain], { '/w/c.txt': shown }),
    [
      {
        type: 'diff',
        oldText: null,
        newText: '',
        path: '/w/b.txt',
        _meta: { kind: 'update', patch: '@@ -1 +1 @@\n-a\n+b', files: 2, previousPath: '/w/a.txt' },
      },
      { ...shown, _meta: { kind: 'update', files: 2 } },
    ],
  )
  assert.throws(() => patchCodexFileNotice('nothing to patch'))
})
