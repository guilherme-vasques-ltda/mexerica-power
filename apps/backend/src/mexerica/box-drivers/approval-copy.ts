// What the approval card asks before a Box action that cannot be undone, in the language the
// account picked. Deleting the Box itself is worded in card-copy.ts; these are the snapshot ones.
import type { DestructiveBoxAction } from './actions'
import type { SupportedLanguage } from '@/mexerica/error-copy'

type Copy = Record<SupportedLanguage, string>

const DELETE_SNAPSHOT: Copy = {
  en: 'Delete the snapshot {snapshot} of the Box {box}',
  'pt-BR': 'Apagar o snapshot {snapshot} da Box {box}',
  'pt-PT': 'Apagar o snapshot {snapshot} da Box {box}',
  es: 'Eliminar la instantánea {snapshot} de la Box {box}',
  'es-AR': 'Eliminar la instantánea {snapshot} de la Box {box}',
  fr: 'Supprimer l’instantané {snapshot} de la Box {box}',
  it: 'Eliminare lo snapshot {snapshot} della Box {box}',
  de: 'Den Snapshot {snapshot} der Box {box} löschen',
  pl: 'Usuń migawkę {snapshot} Box {box}',
  ru: 'Удалить снимок {snapshot} Box {box}',
  uk: 'Видалити знімок {snapshot} Box {box}',
  hi: 'Box {box} का स्नैपशॉट {snapshot} हटाएँ',
  bn: 'Box {box}-এর স্ন্যাপশট {snapshot} মুছে ফেলুন',
  ur: 'Box {box} کا اسنیپ شاٹ {snapshot} حذف کریں',
  gn: 'Embogue ta’ãnga {snapshot} Caja {box} mba’éva',
  id: 'Hapus snapshot {snapshot} dari Box {box}',
  ja: 'Box {box} のスナップショット {snapshot} を削除',
  ko: 'Box {box}의 스냅샷 {snapshot} 삭제',
  th: 'ลบสแนปช็อต {snapshot} ของ Box {box}',
  'zh-Hans': '删除 Box {box} 的快照 {snapshot}',
  'zh-Hant': '刪除 Box {box} 的快照 {snapshot}',
}

const RESTORE: Copy = {
  en: 'Put the Box {box} back to the snapshot {snapshot}, losing everything since',
  'pt-BR': 'Voltar a Box {box} ao snapshot {snapshot}, perdendo tudo o que veio depois',
  'pt-PT': 'Repor a Box {box} no snapshot {snapshot}, perdendo tudo o que veio depois',
  es: 'Volver la Box {box} a la instantánea {snapshot} y perder todo lo posterior',
  'es-AR': 'Volver la Box {box} a la instantánea {snapshot} y perder todo lo posterior',
  fr: 'Remettre la Box {box} à l’instantané {snapshot}, en perdant tout ce qui a suivi',
  it: 'Riportare la Box {box} allo snapshot {snapshot}, perdendo tutto ciò che è venuto dopo',
  de: 'Die Box {box} auf den Snapshot {snapshot} zurücksetzen; alles danach geht verloren',
  pl: 'Przywróć Box {box} do migawki {snapshot}, tracąc wszystko, co było później',
  ru: 'Вернуть Box {box} к снимку {snapshot}; всё, что было после, пропадёт',
  uk: 'Повернути Box {box} до знімка {snapshot}; усе, що було після, зникне',
  hi: 'Box {box} को स्नैपशॉट {snapshot} पर लौटाएँ, उसके बाद का सब मिट जाएगा',
  bn: 'Box {box}-কে স্ন্যাপশট {snapshot}-এ ফেরান, এর পরের সব মুছে যাবে',
  ur: 'Box {box} کو اسنیپ شاٹ {snapshot} پر واپس لائیں، اس کے بعد کا سب کچھ مٹ جائے گا',
  gn: 'Emoĩjey Caja {box} ta’ãnga {snapshot}-pe, okañýta opa oikova’ekue upe rire',
  id: 'Kembalikan Box {box} ke snapshot {snapshot}, semua sesudahnya hilang',
  ja: 'Box {box} をスナップショット {snapshot} に戻す(それ以降の変更は失われます)',
  ko: 'Box {box}을(를) 스냅샷 {snapshot}(으)로 되돌리기, 이후의 모든 내용이 사라짐',
  th: 'คืน Box {box} กลับไปที่สแนปช็อต {snapshot} โดยทุกอย่างหลังจากนั้นจะหายไป',
  'zh-Hans': '将 Box {box} 恢复到快照 {snapshot},之后的所有内容都会丢失',
  'zh-Hant': '將 Box {box} 還原到快照 {snapshot},之後的所有內容都會遺失',
}

const COPY: Record<Exclude<DestructiveBoxAction, 'delete'>, Copy> = {
  delete_snapshot: DELETE_SNAPSHOT,
  restore: RESTORE,
}

/** The card's question for a snapshot action, or undefined for delete, which the guard words. */
export function boxActionQuestion(
  action: DestructiveBoxAction,
  language: SupportedLanguage,
  names: { box: string; snapshot: string },
): string | undefined {
  if (action === 'delete') return undefined

  return COPY[action][language].replace('{box}', names.box).replace('{snapshot}', names.snapshot)
}
