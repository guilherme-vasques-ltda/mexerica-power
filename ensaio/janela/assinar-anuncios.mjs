// Roda no Mac que guarda a chave antiga. Assina os três anúncios do canal antigo e grava só as assinaturas.
// Não publica nada e não mostra a chave.
// Uso: node assinar-anuncios.mjs <pasta apps/desktop> <pasta com os latest*.yml> <X.Y.Z> <SHA256SUMS.txt do run> <saída.json>
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const [app, pasta, versao, somas, saida] = process.argv.slice(2)
const pare = (motivo) => {
  console.error(`PAROU: ${motivo}`)
  process.exit(1)
}

if (!saida) pare('faltou um dos cinco argumentos')
if (existsSync(saida)) pare('o arquivo de saída já existe')
const { keychainKey, signatures } = await import(
  pathToFileURL(resolve(app, 'scripts/mexerica/release-signature.mjs'))
)
const aprovadas = readFileSync(somas, 'utf8')
const anuncios = ['latest-mac.yml', 'latest.yml', 'latest-linux.yml'].map((nome) => {
  const bytes = readFileSync(join(pasta, nome))
  const soma = createHash('sha256').update(bytes).digest('hex')

  if (!aprovadas.split(/\r?\n/u).includes(`${soma}  ${nome}`)) pare(`${nome} não é o arquivo da montagem`)
  if (/^version: (.+)$/mu.exec(bytes.toString('utf8'))?.[1].trim() !== versao)
    pare(`${nome} não anuncia a ${versao}`)

  return { nome, bytes, soma }
})
const chave = keychainKey()
const assinaturas = Object.fromEntries(
  anuncios.map(({ nome, bytes }) => [
    nome,
    signatures(`desktop/stable/${nome}`, bytes, chave).sig.toString('utf8').trim(),
  ]),
)

writeFileSync(saida, `${JSON.stringify({ versao, assinaturas }, null, 2)}\n`, { flag: 'wx' })
for (const { nome, soma } of anuncios) console.log(`${nome} ${soma}`)
console.log(`PRONTO: três assinaturas da ${versao} em ${saida}. Nada foi publicado.`)
