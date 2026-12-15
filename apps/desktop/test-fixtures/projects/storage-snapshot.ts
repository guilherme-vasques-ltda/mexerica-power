import { mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { localDataCapability } from '../../electron/mexerica/bot-data/guidance.ts'
import { localData } from '../../electron/mexerica/bot-data/local.ts'
import { createPrivateRoot } from '../../electron/mexerica/bot-data/private-files.ts'

export async function storageSnapshot() {
  const host = mkdtempSync(join(realpathSync(tmpdir()), 'storage-fixture-'))
  const root = join(host, 'data')

  try {
    createPrivateRoot(root)
    const service = () =>
      localData(root, () => ({
        server: 'demo',
        team: 'demo',
        owner: 'demo',
        actor: 'demo',
        device: 'demo',
        bot: 'Flora',
        runtime: 'demo',
        conversation: 'demo',
        turn: 'demo',
        revision: 1,
        purpose: 'Acompanhar a leitura diária.',
        permissions: ['read', 'save', 'correct', 'preview', 'remove'],
        sourceReady: true,
        supported: true,
        privateTurn: true,
        privateContinuity: true,
        datasets: [
          {
            id: 'reading',
            name: 'Leituras',
            source: 'Informado por você',
            unit: 'páginas',
            labels: { club: 'Clube do livro', study: 'Estudos' },
          },
        ],
      }))
    const capability = localDataCapability(true, service().tool)!

    if (!capability.loadSkill('local-data')) throw new Error('Missing guidance')
    const save = async (key: string, value: number) =>
      JSON.parse(
        await capability.tools[0].run(
          {
            op: 'save',
            key,
            value,
            date: '2026-12-14',
            dataset: 'reading',
            expected: 0,
          },
          new AbortController().signal,
        ),
      )

    await save('club', 24)
    const { receipt } = await save('study', 16)
    const view = service()

    return { databases: view.measure(), rows: view.records(), openId: receipt.id }
  } finally {
    rmSync(host, { recursive: true, force: true })
  }
}
