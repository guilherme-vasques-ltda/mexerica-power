// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { link, mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, test } from 'node:test'

import { createFileMoves } from './file-moves.ts'
import { createFileTexts, readFileText } from './file-texts.ts'

let home = ''
const at = (...names: string[]) => join(home, ...names)
const run = (step: Record<string, unknown>, signal = new AbortController().signal) =>
  createFileTexts((name) => at(name))(readFileText(step)!, signal)
const find = (name: string) => run({ action: 'find_files', name })
const read = (from: string) => run({ action: 'read_file', from })
const write = (to: string, text: string) => run({ action: 'write_file', to, text })
const shown = async (text: string) => {
  await writeFile(at('Desktop', 'x.txt'), text)

  return (await read('Desktop/x.txt')).facts
}

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), 'file-texts-'))
  for (const name of ['Desktop', 'Documents', 'Downloads', 'Private']) await mkdir(at(name))
  await writeFile(at('Private', 'notes.txt'), 'private')
})
afterEach(() => rm(home, { recursive: true, force: true }))

test('finds a file by words of its name, the nearest first, and nothing hidden', async () => {
  await mkdir(at('Documents', 'Casa', 'Luz'), { recursive: true })
  await mkdir(at('Documents', '.cache'))
  await mkdir(at('Documents', 'Conta.app'))
  for (const path of ['Casa/Luz/Conta de março.pdf', 'conta-marco.txt', '.cache/conta marco.txt'])
    await writeFile(at('Documents', path), '')
  await writeFile(at('Documents', 'Conta.app', 'conta marco.txt'), '')
  await symlink(at('Private'), at('Desktop', 'conta marco'))

  assert.deepEqual(await find('conta MARÇO'), {
    result: 'done',
    facts: { files: ['Documents/conta-marco.txt', 'Documents/Casa/Luz/Conta de março.pdf'] },
  })
  assert.deepEqual(await find('notes'), { result: 'not_found' })
})

test('tells when there are more files than it lists, or a name it does not show', async () => {
  for (let i = 0; i < 25; i++) await writeFile(at('Downloads', `foto ${String(i)}.png`), '')
  const many = (await find('foto')).facts

  assert.equal(many?.files?.length, 20)
  assert.equal(many.more, true)
  await writeFile(at('Downloads', 'recibo ana@lab.test.txt'), '')
  assert.deepEqual((await find('recibo')).facts, { files: [], more: true })
  await rm(at('Downloads'), { recursive: true })
  assert.deepEqual((await find('foto')).facts, { files: [], more: true })
})

test('reads a text as it is, and covers what the screen covers', async () => {
  assert.deepEqual(await shown('Título\r\n\r\n  • 10 m² às 9h\n'), {
    text: 'Título\n\n  • 10 m² às 9h\n',
  })
  const long = `${'palavra '.repeat(60)}fim`

  assert.deepEqual(await shown(long), { text: long })
  assert.deepEqual(
    await shown(
      'Ana ana@lab.test\nEntrega 12/03/2027\nA senha do Wi-Fi é azul\nCódigo:\nazul\nfim',
    ),
    { text: 'Ana [redacted]\nEntrega 12/03/2027\n[redacted]\nCódigo:\n[redacted]\nfim' },
  )
})

test('a long text says it goes on, and never ends in the middle of a line', async () => {
  const line = `${'pão com café '.repeat(20)}.`
  const facts = await shown(Array.from({ length: 80 }, () => line).join('\n'))

  assert.equal(facts?.cut, true)
  assert.ok(facts.text!.length <= 12_000 && facts.text!.endsWith('.'))
  assert.deepEqual(await shown(`oi\n${'a '.repeat(2000)}`), { text: 'oi', cut: true })
})

test('does not read what is not a text of these folders, nor a secret', async () => {
  await writeFile(at('Desktop', 'foto.txt'), Buffer.from([0xff, 0xd8, 0xff, 0]))
  await writeFile(at('Desktop', 'big.txt'), 'a\n'.repeat(200_000))
  await writeFile(at('Desktop', 'x.pdf'), 'text')
  await writeFile(at('Desktop', 'senhas.txt'), 'banco azul')
  await writeFile(at('Desktop', 'servidor.txt'), '-----BEGIN OPENSSH PRIVATE KEY-----\nabc')
  await symlink(at('Private', 'notes.txt'), at('Desktop', 'link.txt'))
  await symlink(at('Private'), at('Desktop', 'folder'))
  await mkdir(at('Desktop', 'dir.txt'))

  for (const name of ['foto.txt', 'big.txt', 'x.pdf', 'folder/notes.txt', 'dir.txt', 'link.txt'])
    assert.equal((await read(`Desktop/${name}`)).result, 'invalid_request', name)
  for (const name of ['senhas.txt', 'servidor.txt'])
    assert.equal((await read(`Desktop/${name}`)).result, 'locked', name)
  assert.deepEqual(await read('Desktop/no.txt'), { result: 'not_found' })
})

test('writes a new file, and the folder that is missing', async () => {
  const text = 'Lista\n\tpão às 7h 🎉\n'

  assert.deepEqual(await write('~/Documents/Casa/lista', text), { result: 'done' })
  assert.equal(await readFile(at('Documents', 'Casa', 'lista.txt'), 'utf8'), text)
})

test('never writes over a file, through a link or outside the three folders', async () => {
  await writeFile(at('Desktop', 'notes.txt'), 'mine')
  await link(at('Desktop', 'notes.txt'), at('Desktop', 'other.txt'))
  await symlink(at('Private', 'new.txt'), at('Desktop', 'link.txt'))
  await symlink(at('Private'), at('Desktop', 'folder'))

  for (const name of ['notes', 'other.txt', 'link.txt'])
    assert.deepEqual(await write(`Desktop/${name}`, 'new'), { result: 'target_changed' })
  for (const name of ['folder/a.txt', 'folder/b/a.txt', 'run.command', 'page.html', 'sheet.csv'])
    assert.deepEqual(await write(`Desktop/${name}`, 'new'), { result: 'invalid_request' })
  assert.equal(await readFile(at('Desktop', 'notes.txt'), 'utf8'), 'mine')
  assert.deepEqual(await readdir(at('Private')), ['notes.txt'])
})

test('a step says only what it takes', () => {
  for (const step of [
    { action: 'find_files', name: ' .- ' },
    { action: 'find_files', name: 'a', from: 'Desktop/a' },
    { action: 'read_file', from: 'Library/a.txt' },
    { action: 'read_file', from: 'Desktop/../a.txt' },
    { action: 'write_file', to: 'Desktop/a.txt', text: '' },
    { action: 'write_file', to: 'Desktop/a.txt', text: 'Ana [redacted]' },
    { action: 'write_file', to: 'Desktop/.a.txt', text: 'a' },
    { action: 'write_file', to: 'Desktop/a.txt', text: 'a', ends: 'send' },
    { action: 'write_file', to: 'Desktop/a.txt', text: 'a'.repeat(12_001) },
  ])
    assert.equal(readFileText(step), null, JSON.stringify(step).slice(0, 80))
})

test('a search stops with the person', async () => {
  const stop = new AbortController()

  stop.abort()
  assert.deepEqual(await run({ action: 'find_files', name: 'a' }, stop.signal), {
    result: 'invalid_request',
  })
})

test('a file whose passwords are in other lines than their name is not read at all', async () => {
  const secret = {
    'export.csv': 'name,login,password\nbanco,ana,azul42\n',
    'contas.tsv': 'site\tsenha\nbanco\tazul\n',
    'keys.csv': 'User,Access key ID,Secret access key\nana,x,y\n',
    'list.json': '{\n  "passwords": [\n    "azul"\n  ]\n}',
    'bank.json': '{ "name": "PIN do banco",\n  "value": "azul" }',
    'a.txt': 'Senhas:\nbanco azul\nemail verde',
    'b.md': '# Senhas\n\n- banco azul\n',
    'c.txt': 'Senha do wifi\nazul da casa',
    'd.txt': 'Passwörter\nblau',
    'e.txt': 'Hasła\nniebieski',
    'f.txt': 'Пароли\nсиний',
    'g.txt': 'パスワード\nあお',
    'h.txt': 'पासवर्ड\nनीला',
    'table.md':
      '| Site | Usuário | Senha | Obs |\n| --- | --- | --- | --- |\n| Banco | ana | abacaxi | x |\n',
    'title.txt': 'Senhas (revisado: 02/01)\nbanco azul\n',
    'i.txt': 'apple\nriver\nstone\ncloud\nhouse\ntiger\nlemon\nchair\nocean\nbread\nnight\nlight\n',
  }

  for (const [name, text] of Object.entries(secret)) {
    await writeFile(at('Downloads', name), text)
    assert.deepEqual(await read(`Downloads/${name}`), { result: 'locked' }, name)
  }
})

test('a secret with no name for it is covered, and an ordinary file is not', async () => {
  assert.deepEqual(
    await shown('oi\npostgres://ana:azul@localhost/x\nAuthorization: Basic YW5h\na1b2c-3d4e5\nfim'),
    { text: 'oi\n[redacted]\n[redacted]\n[redacted]\nfim' },
  )
  const plain = {
    'vendas.csv': 'codigo,produto,vencimento\n12,café,12/03/2027\n',
    'lista.txt': 'arroz\nfeijão\ncafé\nsabão\nleite\npão\n',
    'ata.md': '# Ata\n\n- Ana leva o bolo\n- Próxima reunião às 9h\n',
    'estoque.md': '| Código | Validade |\n| --- | --- |\n| 12 | maio |\n',
    'config.json': '{ "theme": "dark", "size": 12 }',
  }

  for (const [name, text] of Object.entries(plain)) {
    await writeFile(at('Documents', name), text)
    assert.deepEqual(await read(`Documents/${name}`), { result: 'done', facts: { text } }, name)
  }
  // A sentence that only speaks of a password does not close the whole file.
  await writeFile(
    at('Documents/rent.txt'),
    'O locatário recebe a senha do portão na entrega das chaves\nFim\n',
  )
  assert.equal((await read('Documents/rent.txt')).result, 'done')
})

test('makes no file that gives orders to an Agent, by its name or by another moved there', async () => {
  const names = ['CLAUDE.md', 'agents.md', 'Skill.md', 'GEMINI.md', 'copilot-instructions.md']

  await writeFile(at('Desktop', 'x.md'), 'oi')
  for (const name of names) {
    assert.deepEqual(
      await write(`Documents/app/${name}`, 'oi'),
      { result: 'invalid_request' },
      name,
    )
    assert.equal(
      await createFileMoves((folder) => at(folder))({
        action: 'move_file',
        from: 'Desktop/x.md',
        to: `Documents/${name}`,
      }),
      'invalid_request',
      name,
    )
  }
  assert.deepEqual(await readdir(at('Documents')), [])
  assert.equal(await readFile(at('Desktop', 'x.md'), 'utf8'), 'oi')
})
