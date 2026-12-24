// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import { folderTree, holds, inCompactList, systemFolders } from './folder-tree.ts'

import type { FolderRole, MailFolder } from '../../../shared/mexerica/mail-contract.ts'
import type { FolderNode } from './folder-tree.ts'

type Case = {
  name: string
  nested: boolean
  folders: string[]
  tree: [number, string, string | null][]
}

/** The iPhone and Android tests read the same file. */
const cases = JSON.parse(
  readFileSync(
    new URL('../../../shared/mexerica/mail-folder-tree-cases.json', import.meta.url),
    'utf8',
  ),
) as Case[]

const folder = (name: string, role: FolderRole = 'other'): MailFolder => ({
  path: name,
  name,
  role,
  unread: 0,
})
const rows = (nodes: FolderNode[], depth = 0): Case['tree'] =>
  nodes.flatMap((node) => [
    [depth, node.label, node.folder?.path ?? null] as Case['tree'][number],
    ...rows(node.children, depth + 1),
  ])

for (const { name, nested, folders, tree } of cases)
  test(name, () => {
    assert.deepEqual(
      rows(
        folderTree(
          folders.map((item) => folder(item)),
          nested,
        ),
      ),
      tree,
    )
  })

test('a label keeps its own id and unread count, whatever its place in the tree', () => {
  const [top] = folderTree([{ path: 'Label_7', name: 'A/B', role: 'other', unread: 3 }], true)

  assert.equal(top.children[0].folder?.path, 'Label_7')
  assert.equal(top.children[0].folder?.unread, 3)
  assert.equal(holds(top, 'Label_7'), true)
  assert.equal(holds(top.children[0], 'Label_7'), false)
})

test('the short list is the inbox, sent mail and spam', () => {
  const all = (['trash', 'junk', 'archive', 'drafts', 'sent', 'inbox', 'other'] as const).map(
    (role) => folder(role, role),
  )

  assert.deepEqual(
    systemFolders(all)
      .filter(inCompactList)
      .map((item) => item.role),
    ['inbox', 'sent', 'junk'],
  )
})
