#!/usr/bin/env python3
"""So para ensaio: troca, por bytes do mesmo tamanho, a chave publica de release por uma de teste.
   trocar-chave.py <arquivo> <chave publica de teste em base64>"""
import base64, sys
REAL = 'iN5D/AbC+Naup838PgMN0bnkoY038wXjff6fi+89zxw='
def ssh(k):
    f = lambda b: len(b).to_bytes(4, 'big') + b
    return base64.b64encode(f(b'ssh-ed25519') + f(base64.b64decode(k))).decode()
p, teste = sys.argv[1], sys.argv[2]
assert len(teste) == len(REAL)
b = open(p, 'rb').read()
n, m = b.count(REAL.encode()), b.count(ssh(REAL).encode())
assert n >= 1, 'chave nao encontrada'
b = b.replace(REAL.encode(), teste.encode()).replace(ssh(REAL).encode(), ssh(teste).encode())
open(p, 'wb').write(b)
print(f'{p}: {n} chave(s) e {m} forma(s) SSH trocada(s)')
