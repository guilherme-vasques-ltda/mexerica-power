// Guia a cópia da chave antiga, do começo ao fim, com um passo por vez na tela.
// Uso: node copia-da-chave.mjs   (na pasta com os outros dois roteiros, o age e o recuperacao.pub)
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline/promises'

const AQUI = import.meta.dirname
const NOME = 'chave-antiga-desktop.age'
const age = join(AQUI, 'age', 'age')
const baixados = join(homedir(), 'Downloads')
const pasta = mkdtempSync(join(tmpdir(), 'copia-da-chave-'))
const arquivo = join(pasta, NOME)
const tela = createInterface({ input: process.stdin, output: process.stdout })
const diga = (...linhas) => console.log(`\n${linhas.join('\n')}`)
const enter = (texto) => tela.question(`\n${texto} `)
const roda = (roteiro, args, input) =>
  spawnSync(process.execPath, [join(AQUI, roteiro), ...args], {
    input,
    encoding: 'utf8',
    stdio: ['pipe', 'pipe', 'pipe'],
  })
const copias = () =>
  existsSync(baixados)
    ? readdirSync(baixados)
        .filter((nome) => /^chave-antiga-desktop.*\.age$/u.test(nome))
        .map((nome) => join(baixados, nome))
        .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)
    : []
const limpa = () => {
  spawnSync('pbcopy', [], { input: '' })
  rmSync(pasta, { recursive: true, force: true })
}
const pare = (motivo, resto) => {
  limpa()
  diga(`PAROU. ${motivo}`, resto)
  process.exit(1)
}

tela.on('SIGINT', () => pare('Você interrompeu.', 'Se já guardou o arquivo no 1Password, apague-o de lá.'))
if (copias().length > 0)
  pare(`Já existe um arquivo ${NOME} em Downloads.`, 'Apague-o e comece de novo.')

diga(
  'CÓPIA DA CHAVE ANTIGA DO MEXERICA',
  'São 4 passos. A chave nunca aparece na tela.',
  '',
  'Passo 1 de 4: criar a cópia protegida.',
  'Se o Mac pedir a senha, digite a senha deste Mac e clique em Permitir.',
)
await enter('Aperte Enter para começar.')
const feita = roda('guardar-chave-antiga.mjs', [age, join(AQUI, 'recuperacao.pub'), arquivo])
const soma = /^PRONTO .* SHA-256 ([a-f0-9]{64})$/mu.exec(feita.stdout)?.[1]

if (!soma) pare('Não consegui criar a cópia.', `Mostre esta linha para quem está ajudando: ${feita.stderr.trim()}`)

spawnSync('open', [pasta])
diga(
  'Cópia criada.',
  '',
  'Passo 2 de 4: guardar no 1Password.',
  `Abri uma pasta com o arquivo ${NOME}.`,
  'No 1Password, crie um item do tipo Documento e arraste o arquivo para ele.',
)
await enter('Quando o arquivo estiver salvo no 1Password, volte aqui e aperte Enter.')
rmSync(arquivo, { force: true })

diga(
  'Apaguei o arquivo deste Mac. Agora só existe o do 1Password.',
  '',
  'Passo 3 de 4: baixar de volta, para conferir.',
  'No 1Password, abra o item e baixe o arquivo na pasta Downloads (Transferências).',
)
for (;;) {
  await enter('Quando terminar de baixar, aperte Enter.')
  if (copias().length > 0) break
  diga(`Não achei o arquivo ${NOME} em Downloads. Confira se ele foi baixado nessa pasta.`)
}

diga(
  'Achei o arquivo.',
  '',
  'Passo 4 de 4: conferir se ele abre.',
  'Copie a sua chave de recuperação do backup (Command + C).',
  'Ela é uma linha que começa com AGE-SECRET-KEY-. Não cole aqui: só copie.',
)
for (let vez = 1; ; vez++) {
  await enter('Depois de copiar, aperte Enter.')
  const colada = spawnSync('pbpaste', []).stdout
  const conferida = roda('conferir-copia.mjs', [age, copias()[0], soma], colada)

  colada.fill(0)
  spawnSync('pbcopy', [], { input: '' })
  if (conferida.stdout.includes('PRONTO')) break
  if (conferida.stderr.includes('não é igual'))
    pare('O arquivo baixado não é igual ao que foi criado.', 'Apague o item do 1Password e comece de novo.')
  if (vez === 3)
    pare(
      'A cópia não abriu com a chave que você copiou.',
      'O arquivo continua no 1Password e em Downloads. Fale com quem está ajudando antes de apagar.',
    )
  diga('Não abriu com o que você copiou. Copie a chave de recuperação inteira e tente de novo.')
}
for (const copia of copias()) rmSync(copia, { force: true })
limpa()
tela.close()
diga(
  'TUDO CERTO.',
  'A cópia do 1Password abre e contém a chave certa.',
  'Apaguei os arquivos deste Mac e limpei o que estava copiado.',
  'Não apague o item do 1Password.',
)
