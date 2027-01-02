// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// What sends away a notice that came over a page, by a whole name: the form behind it stays.
const PUTS_OFF = new Set(
  `
    not now|maybe later|later|no thanks|no thank you|close|dismiss|got it
    |agora não|mais tarde|depois|não obrigado|não obrigada|fechar|dispensar|entendi
    |ahora no|más tarde|no gracias|cerrar|descartar|entendido
    |pas maintenant|plus tard|non merci|fermer|ignorer|compris
    |non ora|più tardi|no grazie|chiudi|ho capito
    |jetzt nicht|nicht jetzt|später|nein danke|schließen|verstanden
    |nie teraz|później|nie dziękuję|zamknij|rozumiem
    |не сейчас|позже|нет спасибо|закрыть|понятно|не зараз|пізніше|ні дякую|закрити|зрозуміло
    |jangan sekarang|nanti|nanti saja|tidak terima kasih|tutup|mengerti
    |今はしない|後で|あとで|閉じる|나중에|다음에|닫기|以后再说|暂不|稍后|关闭|以後再說|暫不|稍後|關閉
    |ไว้ทีหลัง|ไม่ใช่ตอนนี้|ปิด|अभी नहीं|बाद में|बंद करें|এখন না|পরে|বন্ধ করুন|ابھی نہیں|بعد میں|بند کریں
  `
    .normalize('NFKC')
    .split('|')
    .map((name) => name.trim()),
)

export const putsOff = (label: string) =>
  PUTS_OFF.has(
    (
      label
        .normalize('NFKC')
        .toLowerCase()
        .match(/[\p{L}\p{M}\p{N}]+/gu) ?? []
    ).join(' '),
  )
