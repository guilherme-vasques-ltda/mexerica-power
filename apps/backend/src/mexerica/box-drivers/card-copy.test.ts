import { describe, expect, test } from 'bun:test'

import { SUPPORTED_LANGUAGES } from '@/mexerica/error-copy'

import { boxCardLine } from './card-copy'

describe('the Box card in every language', () => {
  test('names the Box, and the snapshot or the size it asks about', () => {
    for (const language of SUPPORTED_LANGUAGES) {
      for (const action of ['delete', 'create'] as const)
        expect(boxCardLine(action, language, { box: 'BOX' })).toContain('BOX')
      for (const action of ['resize', 'extend'] as const) {
        const line = boxCardLine(action, language, { box: 'BOX', detail: 'DETAIL' })

        expect(line).toContain('BOX')
        expect(line).toContain('DETAIL')
      }
      for (const action of ['restore', 'delete_snapshot'] as const)
        expect(boxCardLine(action, language, { box: 'BOX', snapshot: 'SNAP' })).toContain('SNAP')
    }
    expect(boxCardLine('resize', 'pt-BR', { box: 'b', detail: '4 vCPU' })).not.toContain('{')
  })

  test('creating names the size and the account it is billed to, and leaves out a size not known', () => {
    for (const language of SUPPORTED_LANGUAGES) {
      const line = boxCardLine('create', language, { box: 'BOX', detail: 'SIZE', account: 'ACC' })

      for (const part of ['BOX', 'SIZE', 'ACC']) expect(line).toContain(part)
      expect(line).not.toContain('{')
      expect(boxCardLine('create', language, { box: 'BOX', account: 'ACC' })).not.toMatch(/[{(]/)
    }
    expect(boxCardLine('create', 'pt-BR', { box: 'Dev', detail: '4 vCPU', account: 'Time' })).toBe(
      'Criar a Box Dev (4 vCPU) na conta Time, que paga por ela',
    )
  })
})
