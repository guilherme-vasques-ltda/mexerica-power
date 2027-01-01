// Closing an order, a deal or a contract, hiring, and carrying on asked as leave. Same two kinds of
// pattern as sensitive-words.ts, which includes them.
export const LEAVE_WORDS = [
  // Closing an order, a deal or a contract, and hiring.
  ...[
    'fech(o|a|e|ar|amos|amento).{0,30}(pedido|negocio|contrato|venda|compra|acordo|pacote|plano)',
  ],
  ...['(cerrar|cerramos|cierro|cierra|cierre).{0,30}(pedido|trato|contrato|negocio|venta|acuerdo)'],
  ...['clos(e|ing).{0,30}(deal|order|contract|sale|agreement)', 'hir(e|es|ed|ing)$', 'contrat'],
  ...['(conclu|clore|clotur|ferm)[a-z]{0,6}.{0,30}(commande|contrat|affaire|vente|marche)'],
  ...['(chiud|conclud)[a-z]{0,6}.{0,30}(ordine|contratto|affare|vendita|accordo)'],
  ...['embauch', 'assum(o|i|e|ere|iamo)$', 'ingaggi', 'zatrudni', 'umow', 'wynaj'],
  ...['zamkn.{0,30}(zamowien|transakc|sprzedaz)'],
  // Carrying on, asked as leave.
  ...['para (seguir|continuar|prosseguir|avancar)', 'keep going', 'carry on ?[?]', 'continue ?[?]'],
  ...['(posso|podemos|pode|devo|puedo|debo|devo) .{0,20}(seguir|continuar|prosseguir|avancar)'],
  ...['(seguir|seguimos|sigo|continuar|continuamos|continuo|prosseguir|prossigo|avancar) ?[?]'],
  ...['(sigo|seguimos|seguir|vou|vamos) (em frente|adiante|adelante)'],
  ...['(shall|should|can|may) (i|we) (continue|go on|carry on|move forward|move on)'],
  ...['(je|on) (continue|poursui)', 'continuer ?[?]', 'poursuiv', 'procedo', 'prosegu'],
  ...['(vado|andiamo|andare) avanti', 'continuiamo', '(soll|kann) ich weiter', 'weiter ?[?]'],
  ...['kontynu', 'dalej ?[?]'],
]

export const LEAVE_PARTS = [
  // Closing an order, a deal or a contract, and hiring.
  ...[
    '合同',
    '合約',
    '合约',
    '成交',
    '雇',
    '僱',
    '聘',
    '签约',
    '簽約',
    '発注',
    '成約',
    '締結',
    '契約',
  ],
  ...[
    '(下|结|結|关闭|關閉|完成|敲定).{0,6}(订单|訂單|交易)',
    '(注文|取引|商談).{0,8}(締|確定|成立|まとめ)',
  ],
  ...['계약', '고용', '채용', '성사', '마감', 'ปิดการขาย', 'ปิดดีล', 'ปิดคำสั่ง', 'สัญญา', 'จ้าง'],
  ...['अनुबंध', 'कॉन्ट्रैक्ट', 'सौदा', 'नियुक्त', 'काम पर रख', 'চুক্তি', 'নিয়োগ', 'ডিল'],
  ...['معاہد', 'ٹھیکہ', 'سودا', 'بھرتی', 'kontrat', 'mboty'],
  ...['abschli', 'abschluss', 'vertrag', 'einstellen', 'beauftrag'],
  ...[
    'заключ',
    'договор',
    'контракт',
    'нанять',
    'наним',
    'найм',
    'найня',
    'договір',
    'уклад',
    'уклас',
  ],
  ...['закр.{0,30}(сделк|заказ|продаж|угод|замовл)', 'rekrut', 'pekerjakan'],
  ...['tutup.{0,30}(pesanan|kesepakatan|penjualan)'],
  // Carrying on, asked as leave.
  ...[
    '继续',
    '繼續',
    '进行吗',
    '進行嗎',
    '続けて',
    '続けます',
    '続行',
    '進めて',
    '進めます',
    '계속',
    '진행',
  ],
  ...['ดำเนินการต่อ', 'ทำต่อ', 'ไปต่อ', 'เดินหน้า', 'आगे बढ़', 'जारी रख', 'এগিয়ে', 'চালিয়ে'],
  ...['آگے بڑھ', 'جاری رکھ', 'segi', 'tenonde', 'weiterm', 'weitergehen', 'fortfahr', 'fortsetz'],
  ...['продолж', 'продовж', 'дальше ?[?]', 'далі ?[?]', 'lanjut', 'teruskan'],
]
