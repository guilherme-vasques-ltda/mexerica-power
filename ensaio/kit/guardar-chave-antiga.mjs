// Roda no Mac que guarda a chave antiga de assinatura. Cifra a chave para a chave de recuperação do
// backup e grava só o arquivo cifrado. Não mostra a chave nem a grava aberta.
// Uso: node guardar-chave-antiga.mjs <programa age> <arquivo com a chave pública> <saída .age>
import { spawnSync } from 'node:child_process'
import { createHash, createPrivateKey, createPublicKey } from 'node:crypto'
import { existsSync, readFileSync, rmSync } from 'node:fs'

const PUBLICA_DA_ASSINATURA = 'iN5D/AbC+Naup838PgMN0bnkoY038wXjff6fi+89zxw='
const IMPRESSAO_DA_RECUPERACAO = 'c6deafc4abc5541f'
const [age, arquivo, saida] = process.argv.slice(2)
const pare = (motivo) => {
  console.error(`PAROU: ${motivo}`)
  process.exit(1)
}
const soma = (bytes) => createHash('sha256').update(bytes).digest('hex')

if (!age || !arquivo || !saida) pare('faltou um dos três caminhos')
if (existsSync(saida)) pare('o arquivo de saída já existe')
const destino = readFileSync(arquivo, 'utf8').trim()

if (soma(`${destino}\n`).slice(0, 16) !== IMPRESSAO_DA_RECUPERACAO)
  pare('a chave de recuperação não é a esperada')
const lida = spawnSync(
  'security',
  ['find-generic-password', '-s', 'mexerica-release-signing', '-a', 'mexerica-release', '-w'],
  { stdio: ['ignore', 'pipe', 'inherit'] },
)

if (lida.status !== 0) pare('o Mac não liberou a chave')
let publica

try {
  const chave = createPrivateKey(Buffer.from(lida.stdout.toString().trim(), 'base64').toString())

  publica = createPublicKey(chave).export({ type: 'spki', format: 'der' }).subarray(12)
} catch {
  pare('o item do Mac não contém uma chave válida')
}
if (publica.toString('base64') !== PUBLICA_DA_ASSINATURA) pare('esta não é a chave de assinatura antiga')
const cifrada = spawnSync(age, ['-r', destino, '-o', saida], { input: lida.stdout })

lida.stdout.fill(0)
if (cifrada.status !== 0) {
  rmSync(saida, { force: true })
  pare('o age não conseguiu cifrar')
}
const bytes = readFileSync(saida)

if (!bytes.subarray(0, 21).equals(Buffer.from('age-encryption.org/v1'))) pare('a saída não está cifrada')
console.log(`PRONTO ${saida} ${bytes.length} bytes SHA-256 ${soma(bytes)}`)
