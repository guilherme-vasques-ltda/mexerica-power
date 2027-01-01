// Both words are the package's own, so only the rule on the team's name refuses it.
export const TEAM = 'Mercadoria Nacional'

// Invented data: the documents only pass the check digits.
export const PRIVATE = {
  cnpj: '11.222.333/0001-81',
  'cnpj with spaces': '11 222 333 0001 81',
  'start of a cnpj': '11.222.333',
  'cnpj with letters': '12.ABC.345/01DE-35',
  cpf: '529.982.247-25',
  'company name': 'Lumiarte Decorações Ltda',
  'team name': TEAM,
  person: 'Fulana Teixeira',
  amount: 'R$ 48.350,27',
  'amount without a sign': '48.350,27',
  'round amount': '500 reais',
  password: 'senha Tangerina#2026',
  key: 'sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789',
  'name with hidden characters': 'Lumi\u200Barte',
  'cnpj in pieces': '11|222|333|000|181',
  'amount in pieces': 'faturamento 48 350',
  'other digits': '\u0661\u0661\u0662\u0662',
  'hidden characters': 'simples\uFE01\uFE02\uFE03',
  'name spelled out': 'C a s a V e r d e',
}
