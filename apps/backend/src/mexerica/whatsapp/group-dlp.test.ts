import { expect, test } from 'bun:test'
import { groupRisk } from './group-dlp'

test('group checks return only a category', async () => {
  expect(await groupRisk('529.982.247-25 10 reais')).toBe('cpf')
  expect(await groupRisk('529.982.247-25')).toBe('cpf')
  expect(await groupRisk('04.252.011/0001-10')).toBe('cnpj')
  expect(await groupRisk('4111 1111 1111 1111')).toBe('card')
  expect(await groupRisk('chave Pix: test@example.org')).toBe('pix')
  expect(await groupRisk('pix +55 (11) 99999-0000')).toBe('pix')
  expect(await groupRisk('ghp_' + 'aB2c'.repeat(9))).toBe('secret')
  for (const safe of [
    'até amanhã',
    '529.982.247-23',
    '04.252.011/0001-11',
    '4111 1111 1111 1112',
    'aceita pix?',
  ])
    expect(await groupRisk(safe)).toBeNull()
})
