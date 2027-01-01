# Mexerica Engine on a private Linux server

Use a dedicated Linux x64 or ARM64 computer running glibc 2.36 or later.
The CLI host still runs on Node.js 22 or later. The CLI can fetch Node.js on
first use. The computer needs HTTPS access to the Mexerica server, the
official downloads and the selected provider.

## Connect a new bot

1. Install the official CLI release containing the engine. Use the same Linux
   account for enrollment and for the service that runs the bot. Make sure
   the account has an unlocked Secret Service over its session bus, including
   after a restart. A headless server may need a session configured by its
   administrator. The engine cannot use a file-backed credential store.
2. Add a private computer from Desktop. Run `mexerica agent --join -` with
   the join value on standard input. Keep it out of command history. Reuse
   `mexerica agent` for subsequent starts. Use the normal installation paths.
3. In Desktop, add the computer to Vault and verify its fingerprint before
   approving it. From an enrolled owner device create a Vault item named
   `mexerica-engine`. Share it only with the intended computer. The owner
   can also pipe a value directly from a trusted secret manager into
   `mexerica vault set mexerica-engine`. Keep the value out of files and logs.
4. Store one JSON object. For Mexerica AI, set `kind` to `managed` and
   `model` to an available model ID. For an API connection, set `kind` to
   `card`, `model` to the exact model ID, `protocol` to `openai-chat` or
   `anthropic-messages`, `baseUrl` to the provider's HTTPS API base and
   `apiKey` to the provider credential. Omit query parameters and fragments.
   Only those fields are supported. Existing Desktop cards are never copied.
5. Allow up to one catalog refresh (30 seconds plus the Vault read). In
   Desktop, create a bot and choose the computer and model under **Engine
   for this bot**. Check the destination before saving. This selection
   belongs to that form. Existing bots keep their connections.

## Rotation, revocation and recovery

- Each owner has one shared engine item for these computers. Bots using the
  same connection share its availability. Replacing the credential with
  the same model, protocol and destination preserves the profile and
  starts a new session. Changing those settings creates a different profile.
  Restore the previous connection to resume using its profile.
- Stop sharing the item to revoke the connection on a computer. Removing the
  computer from Vault also ends access. Active turns check again before each
  provider request and three seconds after the last background check finishes.
  A delayed response adds to that interval. Previously submitted data may
  already have reached the provider. The next start checks access again.
- If the connection is unavailable, check the service account, session bus,
  Secret Service, item format, sharing and server version. An older client
  omits the VPS selection. An older server may list a computer without
  supporting its remote bots. Restore the matching server before retrying.
- The CLI checks the release checksum and signature for its own version and
  architecture. The host, inventory, notices and engine belong to the same
  archive. Reserve disk for the compressed archive and two extracted copies
  during verification. Each Linux release has its own directory. A failed
  check stops startup. Reinstall that runtime from the official release.
  Reverting the CLI requires the corresponding approved package.

## Moving to Pi

The embedded engine on a private server is off in this code (`MEXERICA_ENGINE_VPS_ENABLED`), so no
Agent there has to move. If it is ever turned on, a
Mexerica AI connection follows the same rules as on Desktop, but one with a key does not move. The
Vault gives that key only to an authorized turn, and Pi keeps its keys in a file, where no longer
sharing the item would not take the key back. Moving it would need the owner to sign Pi in with the
same key on that server, and the host to compare the two and report the pair (`piConnection`).
