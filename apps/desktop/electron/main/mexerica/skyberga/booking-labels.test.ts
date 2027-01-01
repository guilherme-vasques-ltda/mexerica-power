// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { endingOfButton, endingOfLabel } from './label-ending.ts'

const BOOK =
  'Book|Book now|Book a table|Order|Order now|Pre-order|Reserve|Place your order|Confirm booking|Book · $50|Encomendar|Reservar|Reserve já|Pedir|Agendar|Fazer pedido|Confirmar reserva|Marcar consulta|Encargar|Ordenar ahora|Réserver|Commander|Passer la commande|Prendre rendez-vous|Buchen|Jetzt buchen|Zahlungspflichtig bestellen|Bestellung aufgeben|Prenota|Ordina ora|Zarezerwuj|Zamów|Złóż zamówienie|Забронировать|Оформить заказ|Замовити|Pesan sekarang|予約する|注文を確定する|예약하기|주문하기|立即预订|預約|提交订单|จองเลย|สั่งซื้อ|अभी बुक करें|ऑर्डर करें|বুক করুন|অর্ডার করুন|بک کریں|آرڈر کریں'.split(
    '|',
  )
const SHOW =
  'Reservas|Minhas reservas|Meus pedidos|Book club|Notebook|Bookmark|Orders|My orders|Order by|Order history|Order #123|Track order|Ordenar|Ordenar por preço|Commandes|Bestellungen|Pesan|予約一覧|예약 내역|预订记录|我的订单|محفوظ کریں|Заказы|Address book'.split(
    '|',
  )

test('a button that books or orders sends, in every language of the app that names it', () => {
  for (const label of BOOK) assert.equal(endingOfLabel(label, 'AXButton'), 'send', label)
  assert.equal(
    endingOfButton({ role: 'AXButton', label: 'OK', description: 'Encomendar' })?.ends,
    'send',
  )
})

test('what lists, sorts or opens bookings and orders does not', () => {
  for (const label of SHOW) assert.equal(endingOfLabel(label, 'AXButton'), null, label)
  for (const label of ['Book', 'Order', 'Encomendar'])
    assert.equal(endingOfLabel(label, 'AXLink'), null, label)
})
