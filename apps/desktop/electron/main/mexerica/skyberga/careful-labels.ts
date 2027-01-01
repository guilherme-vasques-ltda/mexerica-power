// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/**
 * Buttons where clicking the wrong one costs: they send, pay, delete, or do the opposite of what
 * was asked. A short request may find any other button by a part of its name.
 *
 * Entries are the start of a word, split by spaces; `joined` is for scripts without spaces, found
 * anywhere. Text is compared as `plain` leaves it. This only decides when to ask the person; it
 * approves nothing.
 */
const either = (words: string) => words.normalize('NFKC').trim().replace(/\s+/gu, '|')
const pattern = (starts: string, joined: string) =>
  new RegExp(`(?<![\\p{L}\\p{M}\\p{N}])(?:${either(starts)})|${either(joined)}`, 'u')

const SENDS = pattern(
  `
  send deliver(?!\\p{L}) submit forward reply share post(?!\\p{L}) publish invite call transfer pay buy purchase
  checkout donate place\\sorder
  reserve(?!\\p{L}) book\\s(?:now|an?|the|this|my|your|it|table|room|flight|appointment)(?!\\p{L})
  confirm\\s(?:booking|reservation|appointment) apply\\snow
  (?:confirmar|finalizar|concluir)\\s(?:a\\s|o\\s)?(?:reserva|agendamento|inscrição|pedido)
  reservar(?!\\p{L}) agendar(?!\\p{L}) solicitar(?!\\p{L}) candidatar réserver(?!\\p{L}) reservieren prenota(?!\\p{L}) zarezerwuj забронир заброню
  envi(?!ad) encaminh reencaminh postar respond compartilh partilh public convid ligar mandar
  pagar pague pagam compra
  reenvi compart llam invit mand envoy(?!é) transf répond partag publi appel payer paiement achet
  kirim teruskan balas bagikan terbitkan undang panggil bayar beli
  sende antwort weiterleit teilen veröffentlich anrufen einlad bezahl kaufen bestellen
  überweisen abschicken
  invia(?!t) inoltr rispond condivid pubblic chiama paga acquist
  отправить пересл ответ поделит опублик позвон оплат купить заказать заплатить
  надісл(?!ан) відправ відповіст поділит опублік зателефон сплат купити
  wyśl prześl odpowied udostępn opublik zadzwoń zapłać kup zamów przelej
  भेज जवाब शेयर साझा प्रकाशित कॉल भुगतान खरीद পাঠান(?!ো) উত্তর শেয়ার ফরওয়ার্ড ফরোয়ার্ড
  প্রকাশ কল পেমেন্ট কিনুন
  بھیج جواب شیئر شائع کال ادائیگی خرید emondo embohovái emoherakuã ehenói
  `,
  `
  予約する 予約を確定 예약하기 จองเลย 立即预订 立即預訂 送信 返信 転送 共有 公開 投稿 発信 支払 購入 注文 送金 送る 보내 전송 답장 전달 공유 게시 전화 결제 구매 주문 송금
  ส่ง ตอบกลับ แชร์ เผยแพร่ โพสต์ โทร จ่าย ชำระ ซื้อ
  发送 回复 转发 分享 共享 发布 呼叫 支付 付款 购买 转账 下单 提交 发表 傳送 回覆 轉寄 轉傳 發佈 發布 撥打 購買 送出
  `,
)

// A button with one of these signs the person up. A link only opens the page that does.
const SIGNS = pattern(
  `
  sign\\sup(?!\\p{L}) register(?!\\p{L}) subscribe(?!\\p{L}) join(?!\\p{L}) enrol{1,2}(?!\\p{L}) rsvp create\\s(?:an\\s|my\\s)?account
  inscrever cadastrar(?!\\p{L}) cadastre-se registrar-se registre-se participar(?!\\p{L}) criar\\s(?:uma\\s|minha\\s)?conta
  inscreva-se participe(?!\\p{L}) (?:fazer|enviar|confirmar|concluir|finalizar)\\s(?:a\\s|minha\\s)?inscrição confirmar\\s(?:a\\s|minha\\s)?presença
  inscribir registrarse(?!\\p{L}) registrarme crear\\s(?:una\\s|mi\\s)?cuenta s['’]inscrire créer\\s(?:un\\s|mon\\s)?compte
  registrieren(?!\\p{L}) konto\\serstellen iscriviti iscriversi registrati(?!\\p{L}) crea\\saccount zarejestruj zapisz\\ssię
  зарегистрир записаться зареєструв записатися daftar\\ssekarang पंजीकरण\\sकरें নিবন্ধন\\sকরুন رجسٹر\\sکریں
  `,
  '登録する 申し込む 가입하기 신청하기 立即注册 立即註冊 立即报名 立即報名 สมัครเลย ลงทะเบียนเลย',
)

const DELETES = pattern(
  `
  delet remov eras clear discard empty uninstall close\\saccount exclu apag descart esvazi
  limpar limpe desinstal encerrar\\sconta
  elimin borrar vaciar vacía desech quitar supprim effac vider désinstall résilier
  hapus kosongkan buang lösch entfern leeren verwerf deinstall kündigen cancella rimuov svuot
  scart disinstall
  удал очист стереть видал очист стерти usuń wyczyść opróżnij odinstal
  मिटा हटा खाली अनइंस्टॉल আনইনস্টল মুছ حذف ہٹا embogue
  `,
  `
  削除 消去 破棄 空にする アンインストール 退会 解約 탈퇴 해지 삭제 제거 비우기 지우기 ลบ ล้าง ถอนการติดตั้ง
  删除 移除 清空 清除 丢弃 卸载 注销 刪除 捨棄 解除安裝
  `,
)

// Asked for in the person's own words, never read on a screen.
const PAYS = pattern(
  `
  pay(?!\\p{L}) purchase buy(?!\\p{L}) order(?!\\p{L}) checkout transfer(?!\\p{L})
  pagar pague paga(?!\\p{L}) compre(?!\\p{L}) comprar compra(?!\\p{L}) transfira transferir
  achet achèt payer paye(?!\\p{L}) command(?:e|er)(?!\\p{L}) acquist compra(?:re|lo|la)(?!\\p{L})
  bayar beli kaufe kaufen bezahl bestell überweis оплат купи заказать закажи заплат сплат замов
  zapłać kup(?!\\p{L}) kupić zamów भुगतान खरीद পেমেন্ট কিনুন কিনে ادائیگی خرید
  donat deposit withdraw top\\sup invest(?!ig|ors?(?!\\p{L})) sell(?!\\p{L}) bid(?!\\p{L}) subscribe(?!\\p{L})
  doar(?!\\p{L}) doe(?!\\p{L}) doação sacar saca(?!\\p{L}) saque(?!\\p{L}) lance(?!\\p{L}) recarga
  recarreg\\p{L}*\\s(?:o\\s|meu\\s)*(?:celular|saldo)
  assin(?:ar|a|e)(?!\\p{L})(?!.*(?:documento|contrato|pdf|newsletter))
  donar(?!\\p{L}) retirar\\s(?:dinero|fondos) inviert invertir vend(?:er|e|a|re|i)(?!\\p{L}) puj(?:ar|a)(?!\\p{L})
  faire\\sun\\sdon enchér donare prelev spende einzahl auszahl verkauf biete(?!\\p{L}) gebot
  wpłać wypłać darowizn zainwest sprzeda licyt doładuj
  пожертв пополн поповн инвестир інвест прода ставк
  donasi setor\\suang tarik\\sdana isi\\ssaldo jual(?!\\p{L}) tawaran
  दान निवेश बेच बोली দান বিনিয়োগ বিক্রি عطیہ فروخت بولی
  `,
  `
  支払 購入 注文 送金 買って 결제 구매 주문 송금 จ่าย ชำระ ซื้อ 支付 付款 购买 购买 转账 下单 購買 轉帳
  寄付 入金 出金 チャージ 投資 売却 入札 기부 입금 출금 충전 투자 판매 입찰 บริจาค ฝากเงิน ถอนเงิน เติมเงิน ลงทุน เสนอราคา
  捐款 充值 提现 投资 卖出 出价 儲值 提現 賣出 出價
  `,
)

// Where deleted things go. In Russian and Ukrainian the word is also a shopping cart.
const TRASHES = pattern(
  `
  trash bin(?!\\p{L}) lixeir lixo reciclagem papelera basura corbeille poubelle cestino papierkorb sampah
  kosz(?:a|u|em)?(?!\\p{L}) (?:перемест|отправ|выброс)\\p{L}*\\s(?:[\\p{L}\\p{M}\\p{N}]+\\s){0,3}в\\sкорзин
  переміст\\p{L}*\\s(?:до|в|у)\\sкошик
  ट्रैश ট্র্যাশ ٹریش ردی\\sکی
  `,
  'ゴミ箱 ごみ箱 휴지통 ถังขยะ 废纸篓 回收站 垃圾桶 資源回收筒',
)

const UNDOES = pattern(
  `
  reset cancel undo unsubscribe redefin desfaz restablec deshac anular réinitialis annul batal
  zurücksetz abbrech stornier reimpost отмен сброс скас скин anuluj resetuj रद्द বাতিল منسوخ
  `,
  '取り消 キャンセル リセット 解除 해제 취소 초기화 ยกเลิก รีเซ็ต 取消 重置 撤销 重設',
)

const NOT = `
  not don't won't cannot never without não sem nunca sin ne sans non senza jangan tidak tanpa
  belum nicht kein
  keine ohne nie bez не без ні नहीं न मत बिना না নয় ছাড়া نہیں نہ مت بغیر nahániri 안 않음
`

const DENIES = new RegExp(
  `(?:^no|(?<![\\p{L}\\p{M}\\p{N}])(?:${either(NOT)}))(?![\\p{L}\\p{M}\\p{N}])|` +
    'しない|せず|ません|なし|未読|하지 않|없이|ไม่|อย่า(?!ง)|不|未|勿|無法|无法',
  'u',
)

const denialPrefix = new RegExp(
  `^(?:(?:do\\snot|ne\\spas|no|${either(NOT)})\\s+|不要|不|勿|ไม่|อย่า)`,
  'u',
)
const denialSuffix = /^(?:しない|せず|ません|\s*하지 않)/u
const saveActions = ['save', 'salvar', 'guardar', 'enregistrer', 'speichern', 'salva', '保存']
const startsAction = (label: string, action: string) =>
  label.startsWith(action) && !/^[\p{L}\p{M}\p{N}]/u.test(label.slice(action.length))

export function negatesAction(label: string, action: string): boolean {
  if (!action) return false
  const affirmative = label.replace(denialPrefix, '')
  const actions = saveActions.some((one) => startsAction(action, one)) ? saveActions : [action]

  return actions.some(
    (one) =>
      (affirmative !== label && startsAction(affirmative, one)) ||
      (label.startsWith(one) && denialSuffix.test(label.slice(one.length))),
  )
}

export const careOf = (text: string) => ({
  sends: SENDS.test(text),
  signs: SIGNS.test(text),
  pays: PAYS.test(text),
  deletes: DELETES.test(text),
  trashes: TRASHES.test(text),
  undoes: UNDOES.test(text),
  denies: DENIES.test(text),
})
