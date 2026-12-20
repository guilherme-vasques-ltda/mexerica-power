import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'

import { app, BrowserWindow, session } from 'electron'

import {
  followBrowserPopupAudio,
  prepareBrowserGuestAudio,
  setBrowserPopupAudio,
} from '../../electron/mexerica/browser-audio.ts'

let stage = 'Electron startup'
const timeout = setTimeout(() => {
  console.error(`Browser audio smoke timed out: ${stage}`)
  app.exit(1)
}, 15_000)

const server = createServer((request, response) => {
  response.setHeader('Content-Type', 'text/html; charset=utf-8')
  response.end(
    request.url === '/'
      ? '<!doctype html><body></body>'
      : `<!doctype html><script>
          const audio = new AudioContext();
          const tone = audio.createOscillator();
          const gain = audio.createGain();
          gain.gain.value = 0.15;
          tone.connect(gain).connect(audio.destination);
          tone.start();
          globalThis.started = audio.resume().then(() => audio.state);
        </script>`,
  )
})

app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required')

void app
  .whenReady()
  .then(async () => {
    await new Promise((resolve) => server.listen(0, 'localhost', resolve))
    const url = `http://localhost:${server.address().port}`
    const browserSession = session.fromPartition('persist:browser')
    const atNavigation = new WeakMap()

    app.on('web-contents-created', (_event, contents) => {
      if (contents.session !== browserSession) return
      contents.once('did-start-navigation', () =>
        atNavigation.set(contents, contents.isAudioMuted()),
      )
      contents.setWindowOpenHandler(() => ({
        action: 'allow',
        overrideBrowserWindowOptions: {
          show: false,
          webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false },
        },
      }))
      contents.on('did-create-window', (popup) =>
        followBrowserPopupAudio(contents, popup.webContents),
      )
    })

    const win = new BrowserWindow({
      show: false,
      webPreferences: {
        webviewTag: true,
        sandbox: true,
        contextIsolation: true,
        backgroundThrottling: false,
      },
    })
    const host = win.webContents

    host.on('will-attach-webview', (event, _preferences, params) => {
      if (params.partition === 'persist:browser')
        prepareBrowserGuestAudio(app, host, browserSession, event, params.webpreferences)
    })
    await win.loadURL(url)

    async function loaded(contents, muted) {
      stage = 'first navigation'
      if (contents.isLoadingMainFrame()) await once(contents, 'did-finish-load')
      assert.equal(atNavigation.get(contents), muted, 'audio policy at first navigation')
      assert.equal(contents.isAudioMuted(), muted)
      stage = 'waiting for media playback'
      assert.equal(await contents.executeJavaScript('started'), 'running')
    }

    async function openGuest(id, preferences, muted) {
      stage = 'waiting for a tab guest'
      const event = once(host, 'did-attach-webview')

      await host.executeJavaScript(`{
      const view = document.createElement('webview');
      view.id = ${JSON.stringify(id)};
      view.partition = 'persist:browser';
      view.setAttribute('allowpopups', '');
      view.setAttribute('webpreferences', ${JSON.stringify(preferences)});
      view.src = ${JSON.stringify(`${url}/audio`)};
      document.body.append(view);
      true;
    }`)
      const [, contents] = await event

      await loaded(contents, muted)

      return contents
    }

    async function openPopup(opener, muted) {
      stage = 'waiting for a popup'
      const event = once(opener, 'did-create-window')

      await opener.executeJavaScript(
        `window.open(${JSON.stringify(`${url}/popup`)}, '', 'width=500,height=400'); true`,
        true,
      )
      const [popup] = await event

      await loaded(popup.webContents, muted)

      return popup.webContents
    }

    const personal = await openGuest('personal', 'sandbox=yes', false)
    const bot = await openGuest('bot', 'sandbox=yes,mexericaAgentTab=bot-test', true)
    const popup = await openPopup(bot, true)
    const nested = await openPopup(popup, true)
    const personalPopup = await openPopup(personal, false)

    assert.equal(setBrowserPopupAudio(host, bot, false), true)
    assert.equal(bot.isAudioMuted(), false)
    assert.equal(popup.isAudioMuted(), false)
    assert.equal(nested.isAudioMuted(), false)
    assert.equal(personal.isAudioMuted(), false)
    assert.equal(personalPopup.isAudioMuted(), false)
    await openPopup(bot, false)

    const destroyed = once(bot, 'destroyed')

    await host.executeJavaScript("document.getElementById('bot').remove(); true")
    await destroyed
    const replacement = await openGuest(
      'bot',
      'sandbox=yes,mexericaAgentTab=bot-test,mexericaTabMuted=no',
      false,
    )

    await openPopup(replacement, false)
    assert.equal(personal.isAudioMuted(), false)
    console.log(
      'Electron audio: first navigation, active media, personal tabs, nested popups and guest replacement passed',
    )
  })
  .catch((error) => {
    console.error(error)
    process.exitCode = 1
  })
  .finally(() => {
    clearTimeout(timeout)
    server.close()
    app.exit(process.exitCode || 0)
  })
