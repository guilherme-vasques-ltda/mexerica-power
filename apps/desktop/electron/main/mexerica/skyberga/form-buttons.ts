// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// A button that the Bot says belongs to a form sends it, whatever it is called: "I want to join".
// Only those known to do something else with the form do not.
import { namesOf } from './beside.ts'
import { books, finishes, isDrawn, subscribes } from './booking-labels.ts'
import { careOf } from './careful-labels.ts'
import { putsOff } from './notice-labels.ts'

import type { WorkStep } from './work-step.ts'

const list = (words: string) =>
  words
    .normalize('NFKC')
    .split('|')
    .map((word) => word.trim())
/** To go on to the next part of the form. */
const NEXT = new Set(
  list(`
    next | próximo | próxima | avançar | seguinte | siguiente | suivant | avanti | weiter | dalej | далее | далі
    | berikutnya | 次へ | 다음 | 下一步 | ถัดไป | अगला | পরবর্তী | اگلا
  `),
)
/** To move back in the form, to look for something or to keep what was written. */
const ELSEWHERE = new Set(
  list(`
    back | previous | search | find | save | save draft | edit | clear | add | close
    | voltar | anterior | buscar | pesquisar | procurar | salvar | salvar rascunho | guardar
    | editar | limpar | adicionar | fechar
    | atrás | volver | añadir | agregar | cerrar
    | précédent | retour | rechercher | enregistrer | modifier | ajouter | fermer
    | indietro | cerca | salva | modifica | aggiungi | chiudi
    | zurück | suchen | speichern | bearbeiten | hinzufügen | schließen
    | wstecz | szukaj | zapisz | edytuj | dodaj | zamknij
    | назад | поиск | найти | сохранить | изменить | добавить | закрыть
    | пошук | знайти | зберегти | змінити | додати | закрити
    | kembali | cari | simpan | ubah | tambah | tutup
    | 戻る | 検索 | 保存 | 編集 | 追加 | 閉じる | 뒤로 | 이전 | 검색 | 저장 | 편집 | 추가 | 닫기
    | 上一步 | 返回 | 搜索 | 搜尋 | 儲存 | 编辑 | 編輯 | 添加 | 新增 | 关闭 | 關閉
    | ย้อนกลับ | ค้นหา | บันทึก | แก้ไข | เพิ่ม | ปิด
    | वापस | खोजें | सहेजें | संपादित करें | जोड़ें | बंद करें
    | ফিরে যান | খুঁজুন | সংরক্ষণ করুন | সম্পাদনা করুন | যোগ করুন | বন্ধ করুন
    | واپس | تلاش کریں | محفوظ کریں | ترمیم کریں | شامل کریں | بند کریں
  `),
)

/** Whether a name books, orders or signs up, which only the form of a page does. */
export const ofPage = (label: string) =>
  books(label) || careOf(label.normalize('NFKC').toLowerCase()).signs

const TIME = String.raw`\p{Nd}{1,2}(?:(?::|\s?h\s?)\p{Nd}{2}(?:\s?h)?(?:\s?[ap]\.?\s?m\.?)?|\s?h|\s?[ap]\.?\s?m\.?)`
const HOUR = new RegExp(`^(?:(?:às|as|at|a las|à)\\s)?${TIME}(?:\\s?[-–—]\\s?${TIME})?$`, 'iu')

/** A button that only says an hour, as on a page where one is booked. Nobody is written to there. */
export const isHour = (label: string) => HOUR.test(label.normalize('NFKC').trim())

/** What only shows, sorts or copies something, by how its name begins. */
const SHOW_WORDS = list(`
    see | show | view | more | less | details | expand | collapse | menu | help | filter | sort | copy | print | preview
    | refresh | zoom | play | pause | choose | select | attach | settings
    | ver | veja | mostrar | exibir | mais | menos | detalhes | expandir | recolher | ajuda | filtrar | filtros | ordenar
    | copiar | imprimir | visualizar | atualizar | escolher | selecionar | anexar | configurações
    | más | detalles | contraer | ayuda | actualizar | elegir | seleccionar | adjuntar
    | voir | afficher | plus | moins | détails | développer | réduire | aide | filtrer | trier | copier | imprimer
    | choisir | sélectionner | joindre
    | vedi | mostra | altro | dettagli | espandi | comprimi | aiuto | filtra | ordina | copia | stampa | scegli | seleziona | allega
    | anzeigen | mehr | weniger | einblenden | ausblenden | menü | hilfe | filtern | sortieren | kopieren | drucken | auswählen
    | pokaż | więcej | szczegóły | rozwiń | zwiń | pomoc | filtruj | sortuj | kopiuj | drukuj | wybierz
    | показать | ещё | подробнее | развернуть | свернуть | меню | помощь | фильтр | копировать | печать | выбрать
    | показати | більше | докладніше | розгорнути | згорнути | допомога | копіювати | друк | вибрати
    | lihat | tampilkan | selengkapnya | bantuan | urutkan | salin | cetak | pilih
  `).join('|')
const SHOWS = new RegExp(`^(?:${SHOW_WORDS})(?![\\p{L}\\p{M}])`, 'u')
/** It does two things, and the second may send, as in "Select and continue". */
const TWO = /\s(?:e|y|i|et|und|and|dan|и|і|&|\+)\s/u

/** Whether a name leaves in doubt that the button sends what was filled in. A day or a page does not. */
const inDoubt = (label: string) => {
  const name = label.normalize('NFKC').toLowerCase().trim()

  return sendsForm(name) && (!SHOWS.test(name) || TWO.test(name)) && !/^\p{Nd}+$/u.test(name)
}

/** To leave things as they are, in a notice that offers to delete them. */
const KEEP_WORDS = list(`
    keep | manter | mantener | conservar | garder | conserver | mantieni | conserva | behalten | beibehalten | zachowaj
    | оставить | сохранить | залишити | зберегти | pertahankan | simpan | रखें | রাখুন | رکھیں
  `).join('|')
const KEEPS_IT = new RegExp(`^(?:${KEEP_WORDS})(?![\\p{L}\\p{M}])|残す|保持|保留|유지|เก็บ`, 'u')

/** Whether a button of a notice only puts it away, and so does nothing else. */
export function leaves(label: string) {
  const care = careOf(label.normalize('NFKC').toLowerCase())

  return care.undoes || care.denies || putsOff(label)
}

/** Whether a button of a notice goes on with what it says: "OK", "Continue", "Install". */
export const confirms = (label: string) =>
  !putsOff(label) &&
  !KEEPS_IT.test(label.normalize('NFKC').toLowerCase().trim()) &&
  (inDoubt(label) || NEXT.has(bareOf(label)))

/** To keep what was filled in, which on such a page may be the card or the plan. */
const SAVES = new Set(
  list(`
    save | salvar | guardar | enregistrer | salva | speichern | zapisz | сохранить | зберегти | simpan
    | 保存 | 저장 | 儲存 | บันทึก | सहेजें | সংরক্ষণ করুন | محفوظ کریں
  `),
)
/** To choose what is paid for, as in "Select plan", and not a day or a file. */
const CHOOSES_PLAN = new RegExp(
  '^(?:choose|select|escolher|selecionar|elegir|seleccionar|choisir|sélectionner|scegli|seleziona' +
    '|wybierz|выбрать|вибрати|pilih)\\s(?:.*\\s)?(?:plan|plano|assinatura|subscription|suscripción' +
    '|forfait|formule|abonnement|piano|abbonamento|abonament|тариф|план|подписку|підписку|paket)' +
    '(?![\\p{L}\\p{M}])',
  'u',
)

/** To work out a price, add a line to a list or see a map: whole names, so nothing else hides in one. */
const ON_THE_WAY = new Set(
  list(`
    calculate | calculate shipping | calculate delivery | estimate shipping | add item | add another item | open map
    | calcular | calcular frete | calcular entrega | calcular envio | calcular o frete | adicionar item
    | adicionar outro item | abrir mapa | abrir o mapa
    | calcular envío | calcular el envío | añadir artículo | agregar artículo | añadir ítem | agregar ítem | abrir el mapa
    | calculer | calculer la livraison | calculer les frais de livraison | ajouter un article | ouvrir la carte
    | calcola | calcola spedizione | calcola la spedizione | aggiungi articolo | apri mappa | apri la mappa
    | berechnen | versand berechnen | versandkosten berechnen | artikel hinzufügen | karte öffnen
    | oblicz | oblicz dostawę | oblicz koszt dostawy | dodaj produkt | dodaj pozycję | otwórz mapę
    | рассчитать | рассчитать доставку | добавить товар | добавить позицию | открыть карту
    | розрахувати | розрахувати доставку | додати товар | додати позицію | відкрити карту | відкрити мапу
    | hitung | hitung ongkir | hitung ongkos kirim | tambah item | tambah barang | buka peta
    | 送料を計算 | 送料を計算する | 商品を追加 | 地図を開く | 배송비 계산 | 상품 추가 | 지도 열기
    | 计算运费 | 添加商品 | 打开地图 | 計算運費 | 新增商品 | 開啟地圖
    | คำนวณค่าจัดส่ง | เพิ่มสินค้า | เปิดแผนที่
    | शिपिंग की गणना करें | आइटम जोड़ें | मानचित्र खोलें
    | শিপিং হিসাব করুন | আইটেম যোগ করুন | মানচিত্র খুলুন
    | شپنگ کا حساب لگائیں | آئٹم شامل کریں | نقشہ کھولیں
  `),
)

/**
 * Whether a press may pay, where a card is asked for: a button in doubt, or the one that goes on.
 * What is only drawn as one counts when its whole name finishes or subscribes.
 */
export const mayPay = (role: string, label: string) =>
  role === 'AXButton'
    ? (inDoubt(label) && !ON_THE_WAY.has(bareOf(label))) ||
      [NEXT, SAVES].some((names) => names.has(bareOf(label))) ||
      CHOOSES_PLAN.test(bareOf(label))
    : isDrawn(role) && (finishes(label) || subscribes(label))

const PARTS = /^AX(?:StaticText|Image|Group|Heading|Cell|Unknown)$/u
/** What the Bot says of a button that leaves on the page what was typed there. */
const KEEPS = new Set<unknown>(['other', 'note', 'file'])

/**
 * A click in a page with text not sent yet, on a button whose name does not say what it does, when
 * the Bot did not say it either. `button`: the one that has the part that was named inside.
 */
export async function unsaidEffect(
  planned: WorkStep,
  button: (role: string, label: string) => Promise<{ role: string; name: string } | null>,
): Promise<boolean> {
  const { ends, said, step, selector } = planned

  if (ends || KEEPS.has(said.what) || step?.action !== 'click') return false
  if (step.args.to || step.args.button === 'right' || !selector) return false
  const { role, redactedLabel: label } = selector

  if (role === 'AXButton') return namesOf(planned).some(inDoubt)
  if (!PARTS.test(role)) return false
  const on = await button(role, label)

  return on?.role === 'AXButton' && inDoubt(on.name)
}

/** A name without the arrow or the dots beside it. */
const bareOf = (label: string) =>
  (
    label
      .normalize('NFKC')
      .toLowerCase()
      .match(/[\p{L}\p{M}\p{N}]+/gu) ?? []
  ).join(' ')

export function sendsForm(label: string): boolean {
  const name = label.normalize('NFKC').toLowerCase().replace(/\s+/gu, ' ').trim()
  const bare = bareOf(label)
  const care = careOf(name)

  return !care.undoes && !care.denies && !ELSEWHERE.has(bare) && !NEXT.has(bare)
}
