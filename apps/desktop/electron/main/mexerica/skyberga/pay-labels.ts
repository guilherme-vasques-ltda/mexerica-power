// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The names of buttons and links that finish a purchase or move money. Skyberga, Computer Use and
// the Chrome extension read this one list, so all of them leave the same step to the person.

/** Words that finish a purchase, anywhere in a button or at the start of a link. */
const PAY_LABELS = [
  'make payment',
  'submit payment',
  'submit order',
  'order now',
  'book now',
  'send money',
  'transfer money',
  'enviar pix',
  'fazer pix',
  'enviar dinheiro',
  'enviar dinero',
  'reservar agora',
  'reservar ahora',
  'pay',
  'buy now',
  'place order',
  'place your order',
  'complete purchase',
  'complete order',
  'confirm payment',
  'subscribe now',
  'pagar',
  'comprar agora',
  'comprar ahora',
  'finalizar compra',
  'finalizar pedido',
  'fazer pedido',
  'fechar pedido',
  'confirmar pagamento',
  'confirmar pago',
  'confirmar compra',
  'realizar pedido',
  'payer',
  'acheter maintenant',
  'passer la commande',
  'bayar',
  'beli sekarang',
  'paga',
  'acquista ora',
  'effettua ordine',
  'jetzt kaufen',
  'jetzt bezahlen',
  'bezahlen',
  'kostenpflichtig bestellen',
  'zahlungspflichtig bestellen',
  'zapłać',
  'kup teraz',
  'kupuję i płacę',
  'оплатить',
  'купить сейчас',
  'оформить заказ',
  'оплатити',
  'купити зараз',
  'оформити замовлення',
  'भुगतान करें',
  'अभी खरीदें',
  'পেমেন্ট করুন',
  'এখনই কিনুন',
  'ادائیگی کریں',
  'ابھی خریدیں',
]
/** Pay words joined to another one, also looked for anywhere in a link. */
const PAY_JOINED = ['and pay', 'e pagar', 'y pagar', 'et payer', 'e paga', 'und bezahlen']
/** Words too common to look for inside a longer label. */
const PAY_WHOLE = [
  'buy',
  'transfer',
  'comprar',
  'transferir',
  'acheter',
  'virer',
  'acquista',
  'trasferisci',
  'kaufen',
  'überweisen',
  'kup',
  'купить',
  'перевести',
  'купити',
  'переказати',
  'beli',
  'खरीदें',
  'কিনুন',
  'خریدیں',
]
const PAY_SCRIPTS = [
  '支払う',
  '今すぐ買う',
  '注文を確定',
  '결제하기',
  '바로 구매',
  'ชำระเงิน',
  'ซื้อเลย',
  'สั่งซื้อ',
  '立即支付',
  '立即付款',
  '立即购买',
  '提交订单',
  '立即購買',
  '確認付款',
  '提交訂單',
]

const plain = (value: string) => value.toLowerCase().replace(/\s+/g, ' ').trim()
const words = (value: string) =>
  ` ${plain(value.normalize('NFKD').replace(/\p{Diacritic}/gu, '')).replace(/[^\p{L}\p{N}]+/gu, ' ')} `

/** Whether pressing what has this name pays, buys or transfers. */
export function paysNow(label: string, link: boolean): boolean {
  const text = words(label)
  const withoutAmount = words(label.replace(/r\$|\p{N}/giu, ' '))

  return (
    PAY_LABELS.some((entry) =>
      link ? text.startsWith(words(entry)) : text.includes(words(entry)),
    ) ||
    PAY_JOINED.some((entry) => text.includes(words(entry))) ||
    PAY_WHOLE.some((entry) => withoutAmount === words(entry)) ||
    PAY_SCRIPTS.some((entry) => plain(label).includes(entry))
  )
}
