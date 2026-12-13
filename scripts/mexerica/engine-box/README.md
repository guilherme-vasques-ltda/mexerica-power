# Linux Engine Box image

Run the bootstrap only as the provisioner on a clean Linux image. It needs a
root-owned, already verified `mexerica` CLI, its locally installed Linux runtime
cache directory for exactly that release (including `.version` and
`.receipt-<version>/`), the public HTTPS origin of the backend and the verified
`box-confinement.node` artifact as the fourth argument. Compile that artifact on the
target with `cc -std=c11 -O2 -fPIC -shared -Wl,-z,relro,-z,now -I"$NODE_HEADERS" -o box-confinement.node apps/desktop/local-runtime/mexerica/engine/box-confinement.c`.
Put the
bootstrap files and input paths in root-owned locations without writable parents.
No download, account setup, service start or network request is performed by the
bootstrap. The CLI checks its official runtime signature, cached inventory and
Box launch support before the bootstrap publishes `/opt/mexerica-box`. An older
runtime that includes the Engine but has no isolated host mode is refused.
`wrappers.sha256` lists the
worker, host and Pi entrypoints followed by the confinement module.

The clean image needs `/usr/bin/node` 22 or newer, the backend's separate
service accounts and units, private host D-Bus and Secret Service, and the
backend's isolation proof. The host fails enrollment if its keyring is
unavailable; do not embed a keyring unlock password. Image building does not
prove that the keyring can reopen after restart.

`engine-host` with no arguments opens the private control socket as the host
account and waits. The provisioner calls `engine-host enroll` with the backend
packet on stdin after proof. The host writes its credential to its private
`MEXERICA_AGENT_HOME`, and the worker receives only its one-time join via a
different socket and stdin. The command prints only the host public key.
`engine-host activate` is a root-only control request with no arguments or
stdin. Invoke it only after the backend has persisted activation, on both
creation and resume. Success acknowledges the local launch request, not remote
tunnel health. The worker may resume independently using its own saved device
credential. No supervisor writes a persistent local activation flag.

`pi-child` deliberately rejects direct launches; it is not a way to start Pi
outside the runtime's separately verified confinement mechanism.
