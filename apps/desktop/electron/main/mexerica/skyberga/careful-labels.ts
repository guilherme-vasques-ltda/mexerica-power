// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/**
 * Buttons where clicking the wrong one costs: they send, pay, delete, or do the opposite of what
 * was asked. A short request may find any other button by a part of its name.
 *
 * Entries are the start of a word, split by spaces; `joined` is for scripts without spaces, found
 * anywhere. Text is compared as `plain` leaves it. This only decides when to ask the person; it
 * approves nothing.
 */
const pattern = (starts: string, joined: string) =>
  new RegExp(
    `(?<![\\p{L}\\p{M}\\p{N}])(?:${starts.trim().replace(/\s+/gu, '|')})|${joined.trim().replace(/\s+/gu, '|')}`,
    'u',
  )

const SENDS = pattern(
  `
  send submit forward reply share post(?!\\p{L}) publish invite call transfer pay buy purchase checkout donate
  envi(?!ad) encaminh respond compartilh partilh public convid ligar mandar pagar pague pagam compra
  reenvi compart llam invit mand envoy(?!é) transf répond partag publi appel payer paiement achet
  kirim teruskan balas bagikan terbitkan undang panggil bayar beli
  sende antwort weiterleit teilen veröffentlich anrufen einlad bezahl kaufen
  invia(?!t) inoltr rispond condivid pubblic chiama paga acquist
  отправить пересл ответ поделит опублик позвон оплат купить
  надісл(?!ан) відправ відповіст поділит опублік зателефон сплат купити
  wyśl prześl odpowied udostępn opublik zadzwoń zapłać kup
  भेज जवाब शेयर साझा प्रकाशित कॉल भुगतान खरीद পাঠান(?!ো) উত্তর শেয়ার প্রকাশ কল পেমেন্ট কিনুন
  بھیج جواب شیئر شائع کال ادائیگی خرید emondo embohovái emoherakuã ehenói
  `,
  `
  送信 返信 転送 共有 公開 投稿 発信 支払 購入 보내 전송 답장 전달 공유 게시 전화 결제 구매
  ส่ง ตอบกลับ แชร์ เผยแพร่ โพสต์ โทร จ่าย ชำระ ซื้อ
  发送 回复 转发 分享 共享 发布 呼叫 支付 付款 购买 傳送 回覆 轉寄 轉傳 發佈 發布 撥打 購買
  `,
)

const DELETES = pattern(
  `
  delet remov eras clear discard empty uninstall exclu apag descart esvazi limpar limpe desinstal
  elimin borrar vaciar vacía desech quitar supprim effac vider désinstall
  hapus kosongkan buang lösch entfern leeren verwerf deinstall cancella rimuov svuot scart disinstall
  удал очист стереть видал очист стерти usuń wyczyść opróżnij odinstal
  मिटा हटा মুছ حذف ہٹا embogue
  `,
  `
  削除 消去 破棄 空にする アンインストール 삭제 제거 비우기 지우기 ลบ ล้าง ถอนการติดตั้ง
  删除 移除 清空 清除 丢弃 卸载 刪除 捨棄 解除安裝
  `,
)

const UNDOES = pattern(
  `
  reset cancel undo unsubscribe redefin desfaz restablec deshac anular réinitialis annul batal
  zurücksetz abbrech stornier reimpost отмен сброс скас скин anuluj resetuj रद्द বাতিল منسوخ
  `,
  '取り消 キャンセル リセット 취소 초기화 ยกเลิก รีเซ็ต 取消 重置 撤销 重設',
)

const NOT = `
  not don't never without não sem nunca sin ne sans non senza jangan tidak tanpa belum nicht kein
  keine ohne nie bez не без ні नहीं न मत बिना না নয় ছাড়া نہیں نہ مت بغیر nahániri 안 않음
`
  .trim()
  .replace(/\s+/gu, '|')
const DENIES = new RegExp(
  `(?:^no|(?<![\\p{L}\\p{M}\\p{N}])(?:${NOT}))(?![\\p{L}\\p{M}\\p{N}])|` +
    'しない|ません|なし|未読|하지 않|없이|ไม่|อย่า(?!ง)|不|未|勿|無法|无法',
  'u',
)

export const careOf = (text: string) => ({
  sends: SENDS.test(text),
  deletes: DELETES.test(text),
  undoes: UNDOES.test(text),
  denies: DENIES.test(text),
})
