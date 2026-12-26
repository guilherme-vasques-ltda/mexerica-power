<!-- Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE. -->

# Skyberga's hands on a Mac

40 everyday actions of the mouse and the keyboard in Chrome, Notes, TextEdit, Finder and System Settings, in Portuguese, through the app's own session, guard, driver, executor and steps. Each result is checked from outside Skyberga. It also runs 14 requests that a model had turned into steps (`modelo.json`), and repeats part of the list in Background and with another window in front.

It changes the language, the keyboard and the privacy permissions of the machine, so it only runs on a disposable GitHub runner, never on a person's Mac.

1. On a throwaway branch, replace `../prova-motor/prova.mjs` with:

   ```js
   import { spawnSync } from 'node:child_process'
   const saida = process.argv[process.argv.indexOf('--saida') + 1]
   spawnSync('git', ['sparse-checkout', 'disable'], { stdio: 'inherit' })
   const roteiro = 'apps/desktop/scripts/mexerica/prova-maos/preparar.sh'
   process.exit(spawnSync('/bin/bash', [roteiro, saida], { stdio: 'inherit' }).status ?? 1)
   ```

2. Push it and run `gh workflow run mexerica-prova-motor.yml --ref <branch> -f sistema=macos -f rodadas=1`. It takes about 15 minutes.
3. The `TAXA` lines of the log say how many worked in each mode: `act` (app in front), `modelo`, `segundo` (Background), `atras` (another window in front) and `volta` (the app is brought forward first). Each failure comes with a picture and the controls Skyberga saw.

When `hooks.mjs` complains about a missing export, the app imports something new from Electron or from a module replaced there: add it to the list.

On 2026-12-25: 14 of 40 in front before mexerica-power#2364, 36 of 40 after mexerica-power#2377, and 14 of the 14 requests. The other 4 are System Settings, which stays protected.
