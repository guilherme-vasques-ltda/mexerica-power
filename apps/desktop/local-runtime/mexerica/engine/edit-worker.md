# Mexerica Engine editor artifact

`edit-prepare.mjs` exports `prepareEditor(directory)`. The opt-in build uses
the reader's SHA-256-verified source and license collection and standalone
compiler. It checks both output hashes from `edit-inventory.ts` before
publishing `edit-worker.mjs` and `EDIT-THIRD-PARTY-NOTICES.txt`.

From `apps/desktop`:

```sh
node local-runtime/mexerica/engine/edit-prepare.mjs /absolute/output/directory
node --test local-runtime/mexerica/engine/edit-package.test.mjs
```

Only the build fetches dependencies. The host must verify the installed
artifact and pass its bytes on stdin to `node --permission --input-type=module -`
with `PI_OFFLINE=1`, an IPC channel using JSON serialization, and no permission
grants. The worker sends no ready message. Send exactly one request:

- `{operation:"edit",before:string,input:{oldText:string,newText:string}}`
- `{operation:"write",before:string|null,input:{content:string}}`

`null` means the file does not exist. Each text field and the result accept
at most 32 KiB of well-formed UTF-8 text. The worker replies `{text:string}`
or `{refused:true}`, disconnects, and exits without logging. The host should
enforce a timeout and treat any missing, invalid, or extra response as
refusal.

Pi 1.8.0's factories operate on a fixed virtual path. They do not open or
write real files, start processes, load project configuration, or fetch
anything. The host is responsible for authorization, the safe read of
`before`, the preview, and any eventual write. This build does not stage or
enable the worker in Desktop.
