// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { BUTTON_LABELS } from './button-labels.ts'
import { exportAxLabel } from './decision-redaction.ts'

const HIDDEN = '[redacted]'
const labels = Object.values(BUTTON_LABELS)
  .flatMap((text) => text.split(/[,\n]/u))
  .map((label) => label.trim())
  .filter(Boolean)

test('labels of common apps reach the model in every language of the app', () => {
  // Mail, Finder, browsers, chat and System Settings.
  const real = [
    ...['Reply', 'Reply All', 'Archive', 'Export as PDF…', 'Bluetooth', 'Wi-Fi', 'Don’t Save'],
    ...['Responder', 'Responder a todos', 'Arquivar', 'Exportar PDF', 'Encaminhar', 'Nova aba'],
    ...['Salvar como...', 'Mover para a Lixeira', 'Notificações', 'Privacidade e Segurança'],
    ...['Reenviar', 'Vaciar papelera', 'Répondre à tous', 'Ne pas enregistrer', 'Paramètres'],
    ...['Balas semua', 'Kotak masuk', '全員に返信', 'ゴミ箱に入れる', '전체 답장', '받은 편지함'],
    ...['ตอบกลับทั้งหมด', 'การตั้งค่า', '全部回复', '移到废纸篓', '全部回覆', '收件匣'],
    ...['Allen antworten', 'Papierkorb leeren', 'Rispondi a tutti', 'Posta in arrivo'],
    ...['Ответить всем', 'Корзина', 'Відповісти всім', 'Odpowiedz wszystkim', 'Reencaminhar'],
    ...['सभी को जवाब दें', 'সবাইকে উত্তর দিন', 'سب کو جواب دیں', 'Embohovái', 'Ingresar'],
  ]

  for (const label of real) {
    const sent = exportAxLabel(label)

    assert.ok(sent && !sent.includes(HIDDEN), label)
  }
  assert.notEqual(exportAxLabel('Responder'), exportAxLabel('Arquivar'))
})

test('every entry of the list is sent, and sending it twice changes nothing', () => {
  for (const label of labels) {
    const sent = exportAxLabel(label.replaceAll('*', 'Ana Souza'))

    assert.equal(sent.includes(HIDDEN), label.includes('*'), label)
    assert.notEqual(sent, HIDDEN, label)
    assert.equal(exportAxLabel(sent), sent, label)
  }
})

test('in a mixed label only the known part is sent', () => {
  for (const [label, sent] of [
    ['Enviar para Ana Souza', 'enviar para [redacted]'],
    ['Enviar para Ana Souza e arquivar', 'enviar para [redacted]'],
    ['Send to ana.souza@example.test', 'send to [redacted]'],
    ['Ligar para +55 11 90000-0000', 'ligar para [redacted]'],
    ['Partager avec Équipe Dupont…', 'partager avec [redacted]'],
    ['山田太郎に送信', '[redacted]に送信'],
    ['김민수에게 보내기', '[redacted]에게 보내기'],
    ['发送给王伟', '发送给[redacted]'],
  ] as const)
    assert.equal(exportAxLabel(label), sent)
})

test('personal data and unknown text never leave, even beside a known word', () => {
  for (const label of [
    ...[
      'Ana Souza',
      'Mark',
      'Bill',
      'Skip',
      'Cari',
      'Ton',
      'Eike',
      'マイク',
      '마이크',
      '山田太郎',
      '김민수',
      '王伟',
      'สมชาย ใจดี',
    ],
    ...['ana.souza@example.test', '+55 11 90000-0000', '123.456.789-00', '42', '12/03/2027'],
    ...['Rua São Bento 12', 'Rua das Flores', '221B Baker Street', 'https://example.test/ana'],
    ...['Contrato de venda.docx', 'Open letter to the board', 'Configurações da Ana.pdf'],
    ...['Plano de demissão', 'Resultado do exame', 'Responder Ana Souza', 'Ana Souza Responder'],
    ...['Salvar contrato Souza', 'Inbox (3)', 'Senha: abacaxi', 'Reset password', 'Toolbar X9'],
    ...['Enviar paraAna', 'Reply\u200bAna', '…', 'constructor', '*'],
  ])
    assert.equal(exportAxLabel(label), HIDDEN, label)
})
