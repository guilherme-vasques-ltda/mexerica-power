// The closed list of payment places where Skyberga always stops and asks (MEP-1220). Adding
// or removing an entry is a reviewed change to this file only: no setting reaches it.

/** Sites by host: the domain itself or any of its subdomains. */
export const PAYMENT_DOMAINS: readonly string[] = Object.freeze([
  'paypal.com',
  'checkout.stripe.com',
  'mercadopago.com',
  'mercadopago.com.br',
  'pagseguro.com.br',
  'pagseguro.uol.com.br',
  'pagbank.com.br',
  'picpay.com',
  'bb.com.br',
  'bancobrasil.com.br',
  'caixa.gov.br',
  'itau.com.br',
  'bradesco.com.br',
  'santander.com.br',
  'nubank.com.br',
  'bancointer.com.br',
  'inter.co',
  'c6bank.com.br',
  'btgpactual.com',
  'sicoob.com.br',
  'sicredi.com.br',
])

/** Apps by bundle id: the id itself or one under it. */
export const PAYMENT_BUNDLES: readonly string[] = Object.freeze([
  'com.paypal',
  'com.mercadopago',
  'br.com.uol.ps',
  'com.picpay',
  'br.com.bb',
  'br.gov.caixa',
  'com.itau',
  'br.com.bradesco',
  'com.santander',
  'com.nu',
  'br.com.intermedium',
  'com.c6bank',
  'com.btgpactual',
  'com.sicoob',
  'br.com.sicredi',
])

/** Names, as whole words in the app name or the window title. */
export const PAYMENT_NAMES: readonly string[] = Object.freeze([
  'paypal',
  'stripe checkout',
  'mercado pago',
  'mercadopago',
  'pagseguro',
  'pagbank',
  'picpay',
  'banco do brasil',
  'caixa economica',
  'itau',
  'bradesco',
  'santander',
  'nubank',
  'banco inter',
  'c6 bank',
  'btg pactual',
  'sicoob',
  'sicredi',
])

/** Card fields, as whole words in the target's label. */
export const PAYMENT_FIELDS: readonly string[] = Object.freeze([
  'card number',
  'credit card',
  'debit card',
  'cvv',
  'cvv2',
  'cvc',
  'security code',
  'expiration date',
  'expiry date',
  'numero do cartao',
  'cartao de credito',
  'cartao de debito',
  'codigo de seguranca',
  'validade',
  'data de validade',
])
