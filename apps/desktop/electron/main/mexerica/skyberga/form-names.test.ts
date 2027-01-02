// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { asksDatum, handsOver, writesTo } from './form-names.ts'

test('a field counts when its name asks for one thing, in the languages of the app', () => {
  for (const name of [
    'Nome',
    'Nome completo',
    'Sobrenome',
    'Matrícula',
    'Documento',
    'Telefone celular',
    'E-mail',
    'Endereço',
    'CEP',
    'Cidade',
    'Data de nascimento',
    'Hora',
    'Quantidade',
    'Número do pedido',
    'Nº do pedido',
    'Your name',
    'Postal code',
    'Order number',
    'Nombre',
    'Teléfono',
    'Prénom',
    'Bestellnummer',
    'Telefonnummer',
    'Cognome',
    'Nazwisko',
    'Имя',
    "Ім'я",
    'Nama',
    'Téra',
    'नाम',
    'নাম',
    'ای میل',
    'お名前',
    '電話番号',
    '이름',
    '姓名',
    '電子郵件',
    'ชื่อ',
  ])
    assert.equal(asksDatum(name), true, name)
})

test('a name that is not listed, has none, or speaks of a message does not count', () => {
  for (const name of [
    '',
    'Aa',
    'Quem vem',
    'Escreva aqui',
    'Type here',
    'Observações',
    'Username',
    'Comentário',
    'Comment',
    'Respuesta',
    'Responder',
    'Nachricht',
    'Antwort',
    'Сообщение',
    'メッセージ',
    'Nome do destinatário',
    'Data da mensagem',
    'E-mail message',
    'メール本文',
    '件名',
  ])
    assert.equal(asksDatum(name), false, name)
  assert.equal(writesTo('Mensagem para a equipe'), true)
  assert.equal(writesTo('Nome'), false)
})

test('a button that invites, shares, forwards or lets someone in hands something over', () => {
  for (const name of [
    'Convidar',
    'Convide agora',
    'Compartilhar',
    'Encaminhar',
    'Dar acesso',
    'Invite',
    'Share',
    'Forward',
    'Grant access',
    'Invitar',
    'Partager',
    'Einladen',
    'Weiterleiten',
    'Condividi',
    'Zaproś',
    'Пригласить',
    'Запросити',
    'Undang',
    '招待する',
    '초대',
    '邀请',
    'เชิญ',
  ])
    assert.equal(handsOver(name), true, name)
  for (const name of [
    'Emitir',
    'Reservar',
    'Marcar',
    'Enviar',
    'Send',
    'Submit',
    'Salvar',
    'Agendar',
  ])
    assert.equal(handsOver(name), false, name)
})
