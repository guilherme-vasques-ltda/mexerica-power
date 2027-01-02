// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { paysNow } from './pay-labels.ts'

/** The labels read the wrong way. */
const wrong = (labels: string, pays: boolean, link = false) =>
  labels.split('|').filter((label) => paysNow(label, link) !== pays)

test('a button that finishes a purchase or a transfer is known in every language covered', () => {
  assert.deepEqual(
    wrong(
      'Pay $10|Place your order|Confirm purchase|Confirm order|Purchase|Send payment|Make a payment|Complete your purchase|Transfer $500|Confirm transfer|Buy for $5',
      true,
    ),
    [],
  )
  assert.deepEqual(
    wrong(
      'Concluir compra|Concluir a compra|Finalizar minha compra|Concluir pedido|Confirmar pedido|Realizar pagamento|Efetuar pagamento|Fazer transferência|Transferir agora|Confirmar transferência|Confirmar Pix|Comprar por R$ 50|Comprar!',
      true,
    ),
    [],
  )
  assert.deepEqual(
    wrong(
      'Confirmar la compra|Realizar pago|Tramitar pedido|Confirmar transferencia|Hacer una transferencia',
      true,
    ),
    [],
  )
  assert.deepEqual(
    wrong(
      'Valider la commande|Confirmer le paiement|Confirmer le virement|Commander|Conferma ordine|Conferma pagamento|Conferma il bonifico',
      true,
    ),
    [],
  )
  assert.deepEqual(
    wrong(
      'Jetzt bestellen|Bestellung abschließen|Zahlung bestätigen|Zahlungs\u00adpflichtig bestellen|Überweisung ausführen',
      true,
    ),
    [],
  )
  assert.deepEqual(
    wrong(
      'Potwierdź zakup|Złóż zamówienie|Potwierdź przelew|Подтвердить заказ|Подтвердить платеж|Підтвердити оплату|Підтвердити переказ',
      true,
    ),
    [],
  )
  assert.deepEqual(
    wrong(
      'Konfirmasi pembayaran|Buat pesanan|Transfer sekarang|भुगतान की पुष्टि करें|ऑर्डर करें|অর্ডার নিশ্চিত করুন|ادائیگی کی تصدیق کریں',
      true,
    ),
    [],
  )
  assert.deepEqual(
    wrong(
      '購入する|購入を確定|注文する|결제 확인|송금하기|ยืนยันการชำระเงิน|โอนเงิน|确认支付|确认转账|確認訂單',
      true,
    ),
    [],
  )
})

test('buying with one click and sending an amount pay, and sending anything else does not', () => {
  assert.deepEqual(
    wrong(
      "Comprar com 1 clique|Comprar ya|Bestellung abschicken|Envoyer de l'argent|Send $50|Enviar R$ 50,00|付款",
      true,
    ),
    [],
  )
  assert.deepEqual(
    wrong('Send|Send 2 files|Enviar|Enviar 3 fotos|Abschicken|Envoyer|付款方式', false),
    [],
  )
})

test('giving, depositing, withdrawing, selling and bidding pay as a button, and as a link only open', () => {
  const buttons =
    'Donate|Donate $10|Place your bid|Deposit|Withdraw|Top up|Invest|Sell|Doar|Doar R$ 20|Depositar|Sacar|Investir|Dar um lance|Donar|Faire un don|Dona ora|Jetzt spenden|Wypłać|Пожертвовать|Поповнити|Tarik dana|दान करें|টাকা তুলুন|عطیہ کریں|寄付する|충전하기|ถอนเงิน|充值|儲值'

  assert.deepEqual(wrong(buttons, true), [])
  assert.deepEqual(wrong('Donate $10/month|Bid $50|Sacar tudo|Cash out', true), [])
  assert.deepEqual(wrong(buttons, false, true), [])
  assert.deepEqual(
    wrong(
      'Subscribe $9|Assinar R$ 21,90|Assinar por R$ 21,90/mês|Subscribe for $9/month|Subscribe $9/mo|Subscribe - $9.99 / month|Subscribe US$ 9|Checkout $50|Recarregar R$ 30',
      true,
    ),
    [],
  )
  assert.deepEqual(
    wrong(
      'Subscribe|Unsubscribe|Checkout|Assinar|Assinar documento|Recarregar|Withdraw application|Sell your car guide|Donation history|Best sellers|Depositar arquivo|Meus lances|Setor|Send 3/month|Investidores',
      false,
    ),
    [],
  )
})

test('with its price, a button that starts or goes on pays, and with none or as a link it does not', () => {
  const priced =
    'Assinar agora por R$ 50|Subscribe now for $9|Subscribe CA$ 9|Subscribe NZ$9/month|Continue for $9/month|' +
    'Start trial for $9/month|Get for $9|Checkout CHF 20|Continuar por R$ 80,00|Confirmar R$ 80|' +
    'Confirmar assinatura por R$ 50|Weiter für 9 €|Donate USD 20'

  assert.deepEqual(wrong(priced, true), [])
  assert.deepEqual(
    wrong(
      'Continue|Get|Get started|Start trial|Confirm|Continuar|Confirmar assinatura|Save $5|Get $5 off|' +
        'Continue with 2 items|Ver planos a partir de R$ 50|Confirm 20 USDT notes',
      false,
    ),
    [],
  )
  assert.deepEqual(wrong('Get for $9|Continue for $9/month|Começar por R$ 50', false, true), [])
})

test('ordinary words around shopping, files and forms stay free', () => {
  assert.deepEqual(
    wrong(
      'Confirm|Complete|Confirm email|Order history|Sort order|My orders|Purchase history|Payment methods|Transfer file|Confirm file transfer|Transfer ownership|Place|Make a copy|Send message|Add to cart|Buyer guide',
      false,
    ),
    [],
  )
  assert.deepEqual(
    wrong(
      'Confirmar|Concluir|Concluir tarefa|Confirmar presença|Meus pedidos|Ver pedido|Lista de compras|Formas de pagamento|Transferir arquivo|Confirmar transferência de arquivo|Realizar busca|Fazer login|Adicionar ao carrinho|Enviar',
      false,
    ),
    [],
  )
  assert.deepEqual(
    wrong(
      'Confirmar correo|Mis pedidos|Ver el pedido|Métodos de pago|Hacer clic|Valider|Confirmer|Mes commandes|Moyens de paiement|Conferma|I miei ordini|Metodi di pagamento',
      false,
    ),
    [],
  )
  assert.deepEqual(
    wrong(
      'Bestätigen|Meine Bestellungen|Zahlungsarten|Abschließen|Potwierdź|Moje zamówienia|Подтвердить|Мои заказы|Підтвердити|Мої замовлення|Konfirmasi|Pesanan saya|Kirim pesan',
      false,
    ),
    [],
  )
  assert.deepEqual(
    wrong(
      'पुष्टि करें|मेरे ऑर्डर|নিশ্চিত করুন|تصدیق کریں|購入履歴|注文履歴|주문 내역|결제 수단|ยืนยัน|确认|购买记录|我的订单|訂單記錄',
      false,
    ),
    [],
  )
})

test('a link or a plain text only counts from its start', () => {
  assert.deepEqual(wrong('Confirm purchase|Concluir compra', true, true), [])
  assert.deepEqual(
    wrong('How to confirm purchase details|Como concluir compra com desconto', false, true),
    [],
  )
})

test('formatting preserves the labels of actions and ordinary text', () => {
  for (const link of [false, true]) {
    assert.deepEqual(
      wrong(
        'Concluir\u200bcompra|Confirm\u2060purchase|Pay\u200bnow|Enviar\u200bR$\u200e50|Zahlungs\u00adpflichtig bestellen',
        true,
        link,
      ),
      [],
    )
    assert.deepEqual(
      wrong(
        'Ver\u200bdetalhes|Transferir\u200barquivo|Send\u200b3 files|My\u200borders|Pay\u200bment notes|Pre\u00adpay guide',
        false,
        link,
      ),
      [],
    )
  }
  assert.deepEqual(wrong('How to confirm\u200bpurchase details', false, true), [])
})
