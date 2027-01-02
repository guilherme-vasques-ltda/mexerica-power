# Send confirmation fixture

This branch runs a temporary Electron fixture on a hosted Mac. It does not build or change the product, add a feature switch, or change any workflow. Do not merge the branch.

Run:

```sh
gh workflow run mexerica-prova-motor.yml --ref prova/corner-send-once-mac -f sistema=macos -f rodadas=1
```

Download the `prova-motor-macos-<run-id>-1` artifact. `send-once-mac.json` summarizes the mock confirmation, server effects, keyboard events and crash recovery. `send-once-cookies.json` records the cookie cases. The server is a loopback fixture with temporary local certificates and makes no requests to external sites.

These results cover the disposable test app, not an installed Mexerica candidate or an authorized rollout.
