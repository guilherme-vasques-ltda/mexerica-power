import { expect, test } from 'bun:test'

import { botFolder, fileName } from './names'

test('a bot space has its fixed folders, with free subfolders only under gerados', () => {
  for (const folder of ['recebidos', 'gerados', 'whatsapp', 'conversas', 'backups', 'exportacoes'])
    expect(botFolder(folder)).toBe(folder)
  expect(botFolder('gerados/relatórios/2026')).toBe('gerados/relatórios/2026')
  for (const bad of [
    '',
    'outra',
    'recebidos/sub',
    'gerados/',
    'gerados/../recebidos',
    'gerados/.',
    'gerados/a\\b',
    'gerados/ a',
    'gerados/a.',
    'gerados/a\u0000',
    'gerados/1/2/3/4/5/6/7/8',
    '/gerados',
    42,
  ])
    expect(botFolder(bad)).toBeNull()
})

test('a file name is one plain segment', () => {
  expect(fileName('relatório final.pdf')).toBe('relatório final.pdf')
  expect(fileName('cafe\u0301.txt')).toBe('café.txt')
  for (const bad of ['', '.', '..', 'a/b', 'a\\b', 'a:b', 'x'.repeat(256), ' a', 'a\n', null])
    expect(fileName(bad)).toBeNull()
})
