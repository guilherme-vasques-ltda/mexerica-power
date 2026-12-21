// What the approval card asks before update_box deletes a Box or before a Box is ordered or grown
// while no account limit applies, in the language the account picked. The snapshot actions are
// worded in approval-copy.ts. {box} is the Box's name, {detail} the size or the hours asked for,
// {account} the account a new Box is billed to.
import { boxActionQuestion } from './approval-copy'

import type { SupportedLanguage } from '@/mexerica/error-copy'

type Copy = Record<SupportedLanguage, string>

const DELETE: Copy = {
  en: 'Delete the Box {box} and its disk',
  'pt-BR': 'Apagar a Box {box} e o disco dela',
  'pt-PT': 'Apagar a Box {box} e o respetivo disco',
  es: 'Eliminar la Box {box} y su disco',
  'es-AR': 'Eliminar la Box {box} y su disco',
  fr: 'Supprimer la Box {box} et son disque',
  it: 'Eliminare la Box {box} e il suo disco',
  de: 'Die Box {box} und ihre Festplatte löschen',
  pl: 'Usuń Box {box} i jej dysk',
  ru: 'Удалить Box {box} и её диск',
  uk: 'Видалити Box {box} і її диск',
  hi: 'Box {box} और उसकी डिस्क हटाएँ',
  bn: 'Box {box} ও এর ডিস্ক মুছে ফেলুন',
  ur: 'Box {box} اور اس کی ڈسک حذف کریں',
  gn: 'Embogue Caja {box} ha idisco',
  id: 'Hapus Box {box} beserta disknya',
  ja: 'Box {box} とそのディスクを削除',
  ko: 'Box {box} 및 해당 디스크 삭제',
  th: 'ลบ Box {box} และดิสก์ของ Box นี้',
  'zh-Hans': '删除 Box {box} 及其磁盘',
  'zh-Hant': '刪除 Box {box} 及其磁碟',
}

const CREATE: Copy = {
  en: 'Create the Box {box} ({detail}) on the account {account}, which pays for it',
  'pt-BR': 'Criar a Box {box} ({detail}) na conta {account}, que paga por ela',
  'pt-PT': 'Criar a Box {box} ({detail}) na conta {account}, que paga por ela',
  es: 'Crear la Box {box} ({detail}) en la cuenta {account}, que la paga',
  'es-AR': 'Crear la Box {box} ({detail}) en la cuenta {account}, que la paga',
  fr: 'Créer la Box {box} ({detail}) sur le compte {account}, qui la paie',
  it: 'Creare la Box {box} ({detail}) sull’account {account}, che la paga',
  de: 'Die Box {box} ({detail}) auf dem Konto {account} erstellen, das sie bezahlt',
  pl: 'Utwórz Box {box} ({detail}) na koncie {account}, które za nią płaci',
  ru: 'Создать Box {box} ({detail}) в аккаунте {account}, который за неё платит',
  uk: 'Створити Box {box} ({detail}) в обліковому записі {account}, який за неї платить',
  hi: 'खाते {account} पर Box {box} ({detail}) बनाएँ, जो इसका भुगतान करता है',
  bn: 'অ্যাকাউন্ট {account}-এ Box {box} ({detail}) তৈরি করুন, যা এর খরচ দেয়',
  ur: 'اکاؤنٹ {account} پر Box {box} ({detail}) بنائیں، جو اس کی ادائیگی کرتا ہے',
  gn: 'Emoheñói Caja {box} ({detail}) cuenta {account}-pe, ohepymeʼẽtava hese',
  id: 'Buat Box {box} ({detail}) di akun {account}, yang membayarnya',
  ja: 'アカウント {account} で Box {box} ({detail}) を作成。料金はこのアカウントに請求されます',
  ko: '계정 {account}에서 Box {box} ({detail}) 만들기, 비용은 이 계정이 부담',
  th: 'สร้าง Box {box} ({detail}) บนบัญชี {account} ซึ่งเป็นผู้จ่าย',
  'zh-Hans': '在账户 {account} 上创建 Box {box} ({detail}),费用由该账户支付',
  'zh-Hant': '在帳戶 {account} 上建立 Box {box} ({detail}),費用由該帳戶支付',
}

const RESIZE: Copy = {
  en: 'Shut down the Box {box} and change it to {detail}; what runs on it stops',
  'pt-BR': 'Desligar a Box {box} e mudá-la para {detail}; o que roda nela para',
  'pt-PT': 'Desligar a Box {box} e mudá-la para {detail}; o que corre nela para',
  es: 'Apagar la Box {box} y cambiarla a {detail}; lo que se ejecuta en ella se detiene',
  'es-AR': 'Apagar la Box {box} y cambiarla a {detail}; lo que corre en ella se detiene',
  fr: 'Éteindre la Box {box} et la passer à {detail} ; ce qui y tourne s’arrête',
  it: 'Spegnere la Box {box} e portarla a {detail}; ciò che vi gira si ferma',
  de: 'Die Box {box} herunterfahren und auf {detail} ändern; was darauf läuft, endet',
  pl: 'Wyłącz Box {box} i zmień ją na {detail}; to, co na niej działa, zatrzyma się',
  ru: 'Выключить Box {box} и изменить её на {detail}; всё, что на ней работает, остановится',
  uk: 'Вимкнути Box {box} і змінити її на {detail}; усе, що на ній працює, зупиниться',
  hi: 'Box {box} को बंद करके {detail} पर बदलें; उस पर चल रहा सब रुक जाएगा',
  bn: 'Box {box} বন্ধ করে {detail}-এ বদলান; এতে যা চলছে তা থেমে যাবে',
  ur: 'Box {box} کو بند کر کے {detail} پر بدلیں؛ اس پر چلنے والا سب رک جائے گا',
  gn: 'Embogue Caja {box} ha emoambue {detail}-pe; opa oikóva ipype opáta',
  id: 'Matikan Box {box} dan ubah ke {detail}; yang berjalan di dalamnya berhenti',
  ja: 'Box {box} をシャットダウンして {detail} に変更(実行中の処理は止まります)',
  ko: 'Box {box}을(를) 종료하고 {detail}(으)로 변경, 실행 중인 작업은 멈춤',
  th: 'ปิด Box {box} และเปลี่ยนเป็น {detail} สิ่งที่ทำงานอยู่จะหยุด',
  'zh-Hans': '关闭 Box {box} 并改为 {detail},其上运行的内容会停止',
  'zh-Hant': '關閉 Box {box} 並改為 {detail},其上執行的內容會停止',
}

const EXTEND: Copy = {
  en: 'Keep the computer {box} for {detail} more',
  'pt-BR': 'Manter o computador {box} por mais {detail}',
  'pt-PT': 'Manter o computador {box} por mais {detail}',
  es: 'Mantener la computadora {box} {detail} más',
  'es-AR': 'Mantener la computadora {box} {detail} más',
  fr: 'Garder l’ordinateur {box} {detail} de plus',
  it: 'Tenere il computer {box} per altre {detail}',
  de: 'Den Computer {box} {detail} länger behalten',
  pl: 'Zachowaj komputer {box} o {detail} dłużej',
  ru: 'Оставить компьютер {box} ещё на {detail}',
  uk: 'Залишити комп’ютер {box} ще на {detail}',
  hi: 'कंप्यूटर {box} को {detail} और रखें',
  bn: 'কম্পিউটার {box} আরও {detail} রাখুন',
  ur: 'کمپیوٹر {box} کو مزید {detail} رکھیں',
  gn: 'Eñongatu mohendaha {box} {detail} ve',
  id: 'Pertahankan komputer {box} {detail} lagi',
  ja: 'コンピューター {box} をあと {detail} 使えるようにする',
  ko: '컴퓨터 {box}을(를) {detail} 더 유지',
  th: 'เก็บคอมพิวเตอร์ {box} ไว้อีก {detail}',
  'zh-Hans': '将电脑 {box} 再保留 {detail}',
  'zh-Hant': '將電腦 {box} 再保留 {detail}',
}

const COPY = { delete: DELETE, create: CREATE, resize: RESIZE, extend: EXTEND }

export type BoxCardAction = keyof typeof COPY | 'delete_snapshot' | 'restore'

/** The card's question for an action that asks the person first. */
export function boxCardLine(
  action: BoxCardAction,
  language: SupportedLanguage,
  names: { box: string; snapshot?: string; detail?: string; account?: string },
): string {
  if (action === 'delete_snapshot' || action === 'restore')
    return (
      boxActionQuestion(action, language, { box: names.box, snapshot: names.snapshot ?? '' }) ?? ''
    )

  const line = names.detail
    ? COPY[action][language].replace('{detail}', names.detail)
    : COPY[action][language].replace(' ({detail})', '')

  return line.replace('{box}', names.box).replace('{account}', names.account ?? '')
}
