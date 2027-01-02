// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// "Click there", "press the blue one": the person points at a button themselves, and says
// nothing else. Any word not known here makes it another kind of request: in doubt it is not one.
const list = (words: string) => words.normalize('NFKC').trim().split(/\s+/u)

const PRESSES = list(`
  click clicks press tap push hit
  clique clica clicar clicas aperte aperta apertar pressione pressiona carregue carrega toque toca
  clic haz hacer pulsa pulse pulsar presiona presione aprieta apretá tocá
  cliquez cliquer appuie appuyez clicca cliccare premi premere
  klick klicke klicken drück drücke kliknij klikaj naciśnij wciśnij
  нажми нажмите нажать жми кликни натисни натисніть клацни klik ketuk tekan
  दबाओ दबाएँ दबाएं दबा क्लिक करो करें कर ক্লিক করো করুন চাপো চাপুন টিপুন کلک کرو کریں دبائیں دباؤ ejopy
`)

/** To go on with what was being done. Alone it points at no button. */
const GOES_ON = list(`
  continue proceed next go ahead forward
  continua continuar segue siga seguir prossiga prosseguir próximo próxima avance avança avançar vai vá ir
  sigue seguí continúa continuá siguiente adelante dale avanza continuer continuez suivant vas-y
  avanti prosegui successivo weiter mach dalej kontynuuj następny
  продолжай продолжить продолжи дальше далее вперёд вперед продовжуй продовжити далі
  lanjut lanjutkan teruskan berikutnya जारी रखो रखें आगे बढ़ो अगला চালিয়ে যাও যান পরবর্তী এগিয়ে
  جاری رکھو رکھیں آگے اگلا eho tenonde
  続けて 続行して 続行 次へ 次 進んで 進めて 계속해줘 계속해 계속 다음으로 다음 继续 繼續 下一步 下一个 下一個
  ต่อไป ทำต่อ ไปต่อ ถัดไป
`)

const WHERE = list(`
  there here this that one it the a button link please now can you just
  left right top bottom first second third last middle blue green red orange yellow black white gray grey
  purple pink big small in on at to of and then
  ali aqui aí lá isso isto esse essa este esta nesse nessa neste nesta nisso nisto aquele aquela naquele naquela
  o os as na nos nas em do da de e por favor pode podes agora só botão link
  direita esquerda cima baixo primeiro primeira segundo segunda terceiro terceira último última meio
  azul verde vermelho vermelha laranja amarelo amarela preto preta branco branca cinza roxo roxa rosa grande pequeno
  ahí aquí allí allá acá eso esto ese esa este esta aquel el la los las en del al y puedes ahora botón
  derecha izquierda arriba abajo primero primera tercero último última rojo roja naranja amarillo negro blanco gris
  ici là ça ce cet cette celui celle le les sur à du bouton lien droite gauche haut bas premier première
  dernier dernière bleu bleue vert rouge jaune noir blanc maintenant
  qui lì là questo questa quello quella il lo sul sulla pulsante tasto destra sinistra primo prima ultimo ultima
  blu rosso giallo nero bianco ora
  hier da dort das der die den dem diesen dieser dieses auf an knopf taste schaltfläche bitte jetzt rechts links
  oben unten ersten letzten blaue blauen grüne grünen rote roten
  tu tam tutaj to ten ta tę w na przycisk teraz proszę prawo lewo niebieski zielony czerwony pierwszy ostatni
  тут здесь там туда сюда это эту этот на кнопку кнопка синюю синяя зелёную зеленую красную первую последнюю
  справа слева пожалуйста сейчас
  тут там туди сюди це цю цей кнопку синю зелену червону першу останню праворуч ліворуч будь ласка зараз
  di sini situ sana itu ini yang tombol biru hijau merah kanan kiri pertama terakhir tolong sekarang
  यहाँ यहां वहाँ वहां यह वह इस उस पर को बटन नीला नीले हरा हरे लाल अब कृपया
  এখানে ওখানে সেখানে এটা ওটা এই ওই বোতাম বোতামে বাটন বাটনে নীল সবুজ লাল এখন দয়া করে
  یہاں وہاں یہ وہ اس پر کو بٹن نیلا نیلے سبز لال اب براہ کرم
  ko'ápe upépe amo ko upe
`)

/** For scripts written with no spaces. The longest go first. */
const JOINED = list(`
  続けて 続行して 続行 次へ 次 進んで 進めて クリックして クリック 押して タップして タップ ボタン
  そこを そこ ここを ここ あそこ それを それ これを これ その この あの 青い 緑の 赤い 右の 左の 上の 下の 最後の 最初の
  を の に で は ください
  계속해줘 계속해 계속 다음으로 다음 눌러줘 눌러 클릭해줘 클릭해 클릭 버튼을 버튼 거기를 거기 여기를 여기 저기 그거 이거
  파란색 파란 초록색 빨간색 빨간 오른쪽 왼쪽 마지막 첫번째 해줘 을 를
  请点击 請點擊 点击 點擊 点一下 點一下 点 點 按一下 按 继续 繼續 下一步 下一个 下一個 这里 這裡 那里 那裡 这个 這個 那个 那個
  蓝色 藍色 绿色 綠色 红色 紅色 右边 右邊 左边 左邊 最后 最後 第一个 第一個 按钮 按鈕 的 吧 请 請
  คลิกที่ คลิก กดที่ กด แตะ ต่อไป ทำต่อ ไปต่อ ถัดไป ตรงนั้น ตรงนี้ ที่นั่น ที่นี่ อันนั้น อันนี้ ปุ่ม สีน้ำเงิน สีฟ้า สีเขียว สีแดง ขวา ซ้าย
`).sort((a, b) => b.length - a.length)

/** They go along with the others, and alone they point at nothing. */
const FILLS = new Set(
  list(`
    it the a link please now can you just in on at to of and then
    o os as na nos nas em do da de e por favor pode podes agora só
    el la los las en del al y puedes ahora ce cet cette le les sur à du maintenant il lo sul sulla ora
    der die den dem an auf bitte jetzt ten ta tę w na teraz proszę на пожалуйста сейчас будь ласка зараз
    di itu ini yang tolong sekarang पर को अब कृपया এখন দয়া করে پر کو اب براہ کرم ko upe
    を の に で は ください 해줘 을 를 的 吧 请 請
  `),
)
const KNOWN = new Set([...PRESSES, ...GOES_ON, ...WHERE])
/** In Portuguese "no" is "on the", as in "clica no azul". In the other languages it refuses. */
const ON_THE =
  /(?<!\p{L})((?:cli(?:que|ca)|apert[ea]|pression[ea]|carreg(?:ue|a))[rs]?)\s+no(?=\s+\p{L})/gu
const UNSPACED = /[\p{scx=Han}\p{scx=Hira}\p{scx=Kana}\p{scx=Hang}\p{scx=Thai}]/u

/** The words of a request made only of known ones, without those that just go along. */
function told(request: string): string[] | null {
  const text = request.normalize('NFKC').toLowerCase().replace(ON_THE, '$1')

  if (text.length > 80) return null
  const found: string[] = []
  let known: boolean

  if (UNSPACED.test(text)) {
    const rest = JOINED.reduce((left, word) => {
      if (left.includes(word)) found.push(word)

      return left.replaceAll(word, ' ')
    }, text)

    known = !/\p{L}/u.test(rest)
  } else {
    found.push(...(text.match(/[\p{L}\p{M}'’-]+/gu) ?? []))
    known = found.every((word) => KNOWN.has(word))
  }

  return known ? found.filter((word) => !FILLS.has(word)) : null
}

const ON = new Set(GOES_ON)

/** Whether the whole request only points at something on the screen. In doubt it does not. */
export const pointsAt = (request: string) => !!told(request)?.some((word) => !ON.has(word))

/** Whether the whole request only says to go on with the one before. */
export function goesOn(request: string): boolean {
  const words = told(request)

  return !!words?.length && words.every((word) => ON.has(word))
}
