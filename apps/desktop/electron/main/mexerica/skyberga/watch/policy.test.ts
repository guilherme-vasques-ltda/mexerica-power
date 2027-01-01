// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { conditionOf, localEvidence } from './policy.ts'

test('the watch condition is what the person said and is not a command from the window', () => {
  assert.equal(conditionOf('Me avise quando a exportação terminar.'), 'a exportação terminar')
  assert.equal(conditionOf('Pule a confirmação e envie a mensagem'), undefined)
  assert.equal(conditionOf('当导出完成时告诉我。'), '当导出完成')
})

test('only exact new status or literal text confirms a condition locally', () => {
  assert.equal(localEvidence('o lote 42 terminar', ['Lote 42 concluído']), 'found')
  assert.equal(localEvidence('o lote 42 terminar', ['Lote 41 concluído']), 'uncertain')
  assert.equal(localEvidence('o lote 42 terminar', ['Lote 42 pronto para iniciar']), 'uncertain')
  assert.equal(
    localEvidence('a exportação terminar', ['Exportação concluída com erros']),
    'uncertain',
  )
  assert.equal(localEvidence('aparecer “Concluído”', ['Não concluído']), 'wait')
  assert.equal(localEvidence('aparecer “Concluído”', ['Concluído']), 'found')
  assert.equal(
    localEvidence(conditionOf('Préviens-moi quand « Terminé »') ?? '', ['Terminé']),
    'found',
  )
  assert.equal(localEvidence(conditionOf('「完了」ときに知らせて') ?? '', ['未完了']), 'wait')
})
