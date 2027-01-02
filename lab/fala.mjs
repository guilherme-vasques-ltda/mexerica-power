import { spawn, execFileSync } from 'node:child_process'
const RT = process.env.LAB_ROOT, wait = (ms) => new Promise((r) => setTimeout(r, ms))
const sala = spawn(RT + '/sala', [], { stdio: ['pipe', 'ignore', 'inherit'] }); await wait(3000); sala.stdin.write('eco 1\n')
execFileSync('/usr/bin/say', ['-v', 'Reed (Portuguese (Brazil))', '-o', '/tmp/u.aiff', 'pare de falar agora por favor'])
for (const way of ['motor', 'motor-passa', 'unidade', 'unidade-passa', 'unidade-padrao']) {
  const p = spawn(RT + '/vpio', [way], { stdio: 'inherit' }); const end = new Promise((r) => p.once('exit', r))
  await wait(3000); console.log('== so a pessoa'); sala.stdin.write('play /tmp/u.aiff 1\n'); await wait(3000)
  console.log('== so ela'); const her = spawn('/usr/bin/say', ['-v', 'Luciana', 'Sua agenda de amanhã tem reuniões de manhã e de tarde. A primeira é com a equipe de vendas. A segunda é com o time de projeto.']); await wait(4500)
  console.log('== as duas'); sala.stdin.write('play /tmp/u.aiff 1\n'); await end; her.kill()
}
sala.kill(); process.exit(0)
