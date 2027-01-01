// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Whether a button books or orders something, by its whole name. In part adapted from opensky
// (MIT License, Copyright (c) 2026 Saad Kamal and Opensky contributors). "My orders", "Book club" and
// "Order by" only show or sort, so a name counts from its first word to its last.
const NAMES = `
    (?:pre ?)?(?:book|order|reserve)(?: (?:now|online|here|today|it|this|an?|my|your|the|room|flight|tickets?|table|stay|appointment)(?: .*)?)?
    (?:place|complete|submit|confirm|finish|request|make|schedule) (?:an? |my |your |the )?(?:order|booking|reservation|appointment)
    (?:encomendar|reservar|agendar|pedir)(?: (?:agora|já|aqui|online|um|uma|o|a|meu|minha|mesa|quarto|voo|horário|consulta|visita)(?: .*)?)?
    (?:encomende|reserve|agende|peça)(?: (?:agora|já|aqui|online|seu|sua|o seu|a sua)(?: .*)?)?
    (?:finalizar|concluir|confirmar|fazer|fechar|enviar) (?:o |a |meu |minha |o meu |a minha )?(?:pedido|encomenda|reserva|agendamento)
    marcar (?:uma |a |um )?(?:consulta|horário|visita|hora)
    (?:encargar|reservar|pedir|agendar)(?: (?:ahora|aquí|ya|un|una|el|la|mi|tu|mesa|habitación|vuelo|cita)(?: .*)?)?
    (?:ordenar|ordena|reserva|reservá|pide|pedí|encarga) (?:ahora|ya|aquí)
    (?:realizar|hacer|finalizar|confirmar|tramitar) (?:el |la |mi |tu |un |una )?(?:pedido|reserva|encargo)
    (?:réserver|commander|pré ?commander)(?: (?:maintenant|ici|en ligne|un|une|le|la|ma|mon|votre)(?: .*)?)?
    (?:passer|valider|confirmer|finaliser) (?:la |ma |une |votre )?(?:commande|réservation)
    prendre (?:un )?rendez vous
    (?:(?:jetzt|verbindlich|kostenpflichtig|zahlungspflichtig|online|termin|tisch|zimmer|flug) )*(?:buchen|bestellen|reservieren|vorbestellen)
    (?:bestellung|buchung|reservierung) (?:aufgeben|abschlie(?:ß|ss)en|bestätigen|absenden)
    (?:prenota|ordina|preordina)(?: (?:ora|adesso|subito|qui|online|un|una|il|la|tavolo|camera|volo)(?: .*)?)?
    (?:effettua|completa|conferma|invia) (?:il |la |l )?(?:ordine|prenotazione)
    (?:zarezerwuj|rezerwuj|zamów|zamawiam)(?: (?:teraz|online|stolik|pokój|lot|wizytę))?
    (?:złóż|potwierdź) (?:zamówienie|rezerwację)
    (?:забронировать|бронировать|заказать)(?: (?:сейчас|онлайн|столик|номер|билет|рейс))?
    (?:оформить|подтвердить) (?:заказ|бронирование|бронь)
    (?:забронювати|бронювати|замовити)(?: (?:зараз|онлайн|столик|номер|квиток|рейс))?
    (?:оформити|підтвердити) (?:замовлення|бронювання)
    (?:pesan|booking|reservasi) (?:sekarang|kamar|meja|tiket|online)
    (?:buat|konfirmasi) (?:pesanan|reservasi)
    (?:今すぐ)?(?:予約|注文)(?:する|を確定(?:する)?|を確認する)
    今すぐ(?:予約|注文)
    (?:지금 ?)?(?:예약|주문)(?:하기| 확정)?
    (?:立即|马上|馬上|确认|確認)?(?:预订|預訂|预约|預約|订购|訂購|下单|下單)
    (?:提交|确认|確認)(?:订单|訂單)
    (?:จอง|สั่งซื้อ|สั่ง)(?:เลย|ตอนนี้|ทันที)?
    ยืนยัน(?:การจอง|คำสั่งซื้อ)
    (?:अभी )?(?:बुक|ऑर्डर|आरक्षित) करें
    (?:এখনই )?(?:বুক|অর্ডার|রিজার্ভ) করুন
    (?:ابھی )?(?:بک|آرڈر|ریزرو) کریں
  `
  .trim()
  .split('\n')
  .map((line) => line.trim())
  .join('|')
const BOOKS = new RegExp(`^(?:${NAMES})$`, 'u')
/** With the letters of the currency, as in "R$ 50" and "US$50". */
const PRICE = /(?<!\p{L})\p{L}{0,3}\p{Sc}\s?[\p{Nd}.,]{1,12}|[\p{Nd}.,]{1,12}\s?\p{Sc}/gu
/** What is left before a price: "Book for $120". */
const FOR = / (?:for|from|por|a partir de|desde|pour|für|ab|per|da|za|od|за|от|від|seharga)$/u

/** To finish or go on with what a page asks, by a whole name that says nothing of what that does. */
const FINISH_WORDS = `
  complete|finish|finalize|finalise|confirm|continue|proceed
  |concluir|conclua|finalizar|confirmar|confirme|continuar|prosseguir|prossiga|completar
  |terminar|proceder|confirmá|continuá|finalizá
  |terminer|finaliser|confirmer|continuer|valider|poursuivre
  |completa|conferma|continua|procedi|concludi|termina
  |abschlie(?:ß|ss)en|bestätigen|fortfahren|fortsetzen|fertigstellen
  |zakończ|potwierdź|zatwierdź|kontynuuj|sfinalizuj
  |завершить|подтвердить|продолжить|закончить|завершити|підтвердити|продовжити|закінчити
  |selesaikan|konfirmasi|lanjutkan|lanjut
  |確定(?:する)?|確認する|完了(?:する)?|続ける|続行(?:する)?|확인|확정(?:하기)?|완료(?:하기)?|계속(?:하기)?
  |完成|确认|確認|确定|继续|繼續|ยืนยัน|ดำเนินการต่อ|เสร็จสิ้น
  |पुष्टि करें|जारी रखें|पूरा करें|নিশ্চিত করুন|চালিয়ে যান|সম্পূর্ণ করুন
  |تصدیق کریں|جاری رکھیں|مکمل کریں|emohu ã|emoañete
`.replace(/\n\s*/gu, '')
const FINISHES = new RegExp(
  `^(?:.+ (?:and|e|y|et|und|i|и|і|dan) )?(?:${FINISH_WORDS})(?: (?:now|agora|ahora|maintenant|ora|jetzt|teraz|сейчас|зараз|sekarang))?$`,
  'u',
)

const wordsOf = (label: string) =>
  (
    label
      .normalize('NFC')
      .toLowerCase()
      .match(/[\p{L}\p{M}\p{N}]+/gu) ?? []
  ).join(' ')

export const finishes = (label: string) => FINISHES.test(wordsOf(label))

/** What a page may draw as a button: a link, a picture or only words. */
const DRAWN = /^AX(?:Link|Image|StaticText|Group|Heading|Unknown)$/u

export const isDrawn = (role: string) => DRAWN.test(role)

/** Whether a press on this finishes what the page asks, for a button or for what is drawn as one. */
export const finishesAs = (role: string, label: string) =>
  (role === 'AXButton' || isDrawn(role)) && finishes(label)

/** To subscribe, by a whole name: a longer one is a text about it. */
const SUBSCRIBES = new Set(
  `
    subscribe|subscribe now|assinar|assinar agora|assine|assine agora|assine já|subscrever|subscrever agora
    |suscribirse|suscribirme|suscríbete|suscribite|suscribirse ahora|s abonner|je m abonne|abonnez vous
    |abonnieren|jetzt abonnieren|abbonati|abbonati ora|subskrybuj|подписаться|оформить подписку
    |підписатися|оформити підписку|berlangganan|berlangganan sekarang|登録する|定期購入|購読する
    |구독|구독하기|订阅|訂閱|立即订阅|立即訂閱|สมัครสมาชิก|सदस्यता लें|সাবস্ক্রাইব করুন|سبسکرائب کریں
  `
    .split('|')
    .map((name) => name.trim()),
)

export const subscribes = (label: string) => SUBSCRIBES.has(wordsOf(label))

export function books(label: string): boolean {
  const name = label.normalize('NFC').toLowerCase()
  const bare = name.replace(PRICE, ' ')
  const words = (bare.match(/[\p{L}\p{M}\p{N}]+/gu) ?? []).join(' ')

  return BOOKS.test(bare === name ? words : words.replace(FOR, ''))
}
