# Linux Engine Box image

## Maintenance

Replace the image; do not update the host or an agent CLI in place. The
isolated worker does not advertise or accept individual agent updates and
the automatic update sweep skips these machines.

1. Prepare and qualify a clean replacement image with the verified runtime
   and confinement artifacts below. Do not copy the running machine's
   credential store, registration or Vault keys into the image.
2. Quiesce work and confirm that another enrolled device can read each
   retained Vault item and entry. If any would lose its last reader, stop
   and share it with another device first.
3. Use the normal Box removal flow. Confirm Vault retirement and provider
   cleanup before replacing the machine. If removal fails, reconcile the
   recorded machine and retry cleanup; do not reuse its registration.
4. Provision from the replacement image with a fresh identity. Repeat
   isolation verification and enrollment, then have the owner approve the
   new Vault reader and verify access. A rollback also needs a clean image
   and new enrollment, never a restored credential snapshot.

## Image preparation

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

## Opening the host keyring

Include `/usr/bin/fuser` (Debian `psmisc`) explicitly in the image. Do not
rely on recommended packages of `procps` (which supplies `pgrep`). The loop
backing check also requires `losetup`.

Only the trusted provisioner can supply the unlock input. After the units are
installed and loaded, run `/usr/bin/python3 -I -S unlock-keyring.py` as the
provisioner with a private pipe on standard input. The input must come directly
from the authorized secret source, without an added newline. Never use a file,
an environment variable, a command argument or shell tracing. The script
refuses a pre-existing directory or channel and writes only after the socket
holders identify one reader, the actual keyring service process. A zero exit
means the input was delivered, **not** that the collection is unlocked.

The service manager opens the private FIFO before changing identity. Do not add
an `ExecStartPost` command to this service: it would become an additional
reader. After delivery the provisioner removes the FIFO and directory; the
service also cleans up when it stops. Enrollment and resume require a single
daemon whose main PID owns the bus name and whose default collection is
unlocked. A restart cannot replay the input. An unattended machine without an
authorized unlock source must stay unavailable.

## Qualifying a disposable image

The infrastructure provisioner owns this procedure. Never run it on a user
machine, a provisioned Box, a shared volume or the production host. Use a new
disposable image, **before** enrolling it. Run tests with synthetic data only.
The test volume must be a separate ext4 loop volume at `/srv/mexerica-box`,
backed by a fully reserved file at `/data/mexerica-box-volumes/work.ext4`.
Set `nosuid,nodev`; the mount point must be root-owned and unwritable when
unmounted. The collector refuses more than 64 MiB or 2,048 inodes. Do not
extrapolate the results to larger volumes or other images.

1. Export the policy with `bun scripts/mexerica/engine-box/qualify.ts policy`.
   Use the output from the same source revision as the image. In a private,
   root-owned `/var/lib/mexerica-box-lab` directory (0700), place the policy
   as `policy.json` with the measured `EXPECT_BYTES` and `EXPECT_INODES`
   added, and save its original `policy` field separately in `policy.sha256`.
   The `LAB-ONLY` marker must contain `mexerica-box-lab`. Use 0600 for files.
2. Install a root-owned `smoke` executable (0700) which completes a real
   fixture turn over the tunnel, using the disposable credential store.
   It must return zero and print exactly `turn=ok tunnel=ok vault=ok` only
   after checking all three. Never use a stub that returns success.
3. Run `volume-cells.sh --phase <phase>` once for each real transition:
   `initial`, `restart` (system reboot), `paused-resume`, `auto-paused-resume`
   and `update`. The provisioner performs the transition, waits for the
   matching installation to return, then runs the collector. A missing
   transition invalidates the run. The collector checks block and inode
   pressure, bounded temporary filesystems and logging, permitted writes,
   missing mount and backing allocation. It appends only numerical checks
   and verdicts to `evidence.jsonl`.
4. On the trusted build machine, compare the approved snapshot and four
   digests in `manifest.txt` (the `MEXERICA_BOX_ENGINE_IMAGE` format) with
   independent measurements in `measured.json`: `cleanImage`, `kernel`,
   `artifacts` (`worker`, `engineHost`, `piChild`, `confinement`) and `volume`
   (`bytes`, `blockBytes`, `blocks`, `inodes`, `backing`). Use the measured
   kernel release, file digests, filesystem geometry and backing type, not
   values copied from the expected manifest.
5. Run `bun scripts/mexerica/engine-box/qualify.ts receipt <evidence-directory>`.
   It writes `volume-proof.json` only after 50 distinct measured successes;
   it never replaces an existing receipt. Only the provisioner installs it
   beside the verified entrypoints, outside every agent-writable path.
   Destroy the temporary machine and credentials even on failure.

Requalify after any image, kernel, executable, geometry or policy change.
At runtime, recheck the receipt and live service policy before enrollment,
after restart or resume, and on every new authorization. Never run the
pressure tests on the user's data. A missing receipt is not a reason to
disable verification.
