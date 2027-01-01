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

export function books(label: string): boolean {
  const name = label.normalize('NFC').toLowerCase()
  const bare = name.replace(PRICE, ' ')
  const words = (bare.match(/[\p{L}\p{M}\p{N}]+/gu) ?? []).join(' ')

  return BOOKS.test(bare === name ? words : words.replace(FOR, ''))
}
