// Roda no Mac que guarda a chave de release. Assina as somas dos oito pacotes, o install.sh e o anúncio da versão.
// Grava só as assinaturas. Não publica nada e não mostra a chave.
// Uso: node assinar-anuncios-cli.mjs <pasta com as 8 somas e os pacotes de Mac> <install.sh> <X.Y.Z> <saída.json>
import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { keychainKey, signatures } from './release-signature.mjs'

const [pasta, instalador, versao, saida] = process.argv.slice(2)
const pare = (motivo) => {
  console.error(`PAROU: ${motivo}`)
  process.exit(1)
}

if (!saida || !/^\d+\.\d+\.\d+$/u.test(versao)) pare('uso: <pasta> <install.sh> <X.Y.Z> <saída.json>')
if (existsSync(saida)) pare('o arquivo de saída já existe')
const somas = readdirSync(pasta).filter((nome) => /^nuphos-[a-z0-9_-]+\.tar\.gz\.sha256$/u.test(nome))

if (somas.length !== 8) pare(`esperava 8 somas, achei ${somas.length}`)
const script = readFileSync(instalador)
const itens = [
  ...somas.map((nome) => {
    const soma = readFileSync(join(pasta, nome))
    const pacote = join(pasta, nome.slice(0, -'.sha256'.length))

    // Os pacotes de Linux não vêm ao Mac; a soma deles foi conferida na chegada.
    if (existsSync(pacote)) {
      const real = createHash('sha256').update(readFileSync(pacote)).digest('hex')

      if (soma.toString('utf8').split(/\s/u)[0] !== real) pare(`${pacote} não confere com a sua soma`)
    }

    return [`cli/v${versao}/${nome}`, soma]
  }),
  [`cli/v${versao}/install.sh`, script],
  ['cli/latest', Buffer.from(`${versao}\n`)],
  ['cli/install.sh', script],
]
const chave = keychainKey()
const assinaturas = Object.fromEntries(
  itens.map(([nome, bytes]) => {
    const { sig, sshsig } = signatures(nome, bytes, chave)

    return [nome, { sig: sig.toString('utf8'), sshsig: sshsig.toString('utf8') }]
  }),
)

writeFileSync(`${saida}.parcial`, `${JSON.stringify({ versao, assinaturas }, null, 2)}\n`)
renameSync(`${saida}.parcial`, saida)
console.log(`PRONTO: ${itens.length} arquivos assinados para a ${versao}. Nada foi publicado.`)
