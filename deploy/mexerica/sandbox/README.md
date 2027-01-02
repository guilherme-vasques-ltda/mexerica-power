# Disposable containers on a stock computer

This is an optional Linux service for a dedicated team's VPS prepared by
[`install-machine.sh`](../../../apps/cli/install-machine.sh). Each job runs one POSIX
shell script in a fresh container. Files in it disappear with the job. A container
shares the host kernel, so keep unrelated customers on separate computers.

## Prepare the computer

Use a dedicated stock VPS with systemd, cgroups, the stock Node.js installation
and Docker Engine already running. The Docker CLI must be at `/usr/bin/docker`.
Keep `mexerica-agent` out of the Docker group and never give it a Docker socket,
a daemon API endpoint or administrator privileges. The installer refuses an agent
that can write the default socket. Only the separate `mexerica-sandbox` service
needs daemon access. Treat that service and its files as administrator code.

1. Load an approved Linux image locally with `/bin/sh` and the tools a job may use.
   Choose one without secrets, sensitive files, custom volumes or privileged setup.
   The service checks that the image declares no volumes. It never pulls an image.
2. From a trusted copy of this directory on the VPS, set `IMAGE` to the reviewed
   local image reference. Inspect the full immutable image ID and approve that ID.
3. Run the installer as root with that ID. It creates a service user, installs
   root-owned files, starts the service and probes it as the agent.

```sh
docker image inspect --format '{{.Id}}' "$IMAGE"
sh install.sh "$APPROVED_IMAGE_ID"
```

The probe should print `mexerica-sandbox-v1`. It only checks the local image and
the private socket. To run the end-to-end Docker test on a disposable test host,
use an image with `id`, `cat` and `sleep` and a test account allowed to use Docker.
This creates and removes containers. The same test suite without the variable
uses a local socket and a simulated Docker CLI.

```sh
MEXERICA_TEST_SANDBOX_IMAGE="$APPROVED_IMAGE_ID" node --test sandbox.test.mjs
```

## Enable the isolated route

The stock computer must be linked, active and online. Add its **device ID**
to the comma-separated `MEXERICA_SANDBOX_STOCK_DEVICES` on the backend and apply
the backend configuration. Keep the stock computer's general shell permission
off. A computer already permitted to run local commands can use the installed
broker without a separate list entry. The router also requires agent routing
to be enabled. Users still need to manage the selected computer in its team.
Approval is bound to the installation generation. Replacement, suspension
and loss of permission prevent dispatch.

The service listens only on `/run/mexerica-sandbox/run.sock`. It permits two
simultaneous operations per VPS, a 48 KiB script, 20 seconds including startup
and 512 KiB combined output. Containers run as UID 65534 with no network access
outside the container, no host mounts, no extra capabilities, a read-only root,
a 64 MiB scratch directory at `/tmp`, half a CPU, 256 MiB memory and 64 processes.
No image options, host credentials or device paths travel with the script.
A lost result is uncertain. Check before submitting another job.

## Disable or recover

Remove the device from the backend list and apply the configuration. Stop the
broker on the VPS to disable containers even if the general shell is enabled.

```sh
systemctl disable --now mexerica-sandbox.service
docker ps -a --filter label=app.mexerica.sandbox=disposable-v1
```

The service reaps containers with that reserved label at startup and shutdown.
Keep the label exclusive to this service. If Docker was unavailable during cleanup,
restore Docker and restart the service to reap leftovers before offering more work.
Review `journalctl -u mexerica-sandbox.service` for startup or cleanup failures.
The agent and the machine enrollment services are independent of this unit.

## Routing and team accounts

With `MEXERICA_SANDBOX_ROUTING=true`, call `sandbox_targets` in an active
conversation to preview the recommendation. It does not start a computer.
Use `sandbox_run` with the same options and one short command. To pin a
destination, supply its exact `targetId`. The command and destination need
approval together. A change of destination requires another approval.

- Request `isolated` (default) for a new container or cloud sandbox. Add
  `offline` for a stock container without networking. Use `existing` only
  to run directly on a selected computer with shell access.
- `auto` gives eligible stock containers priority over team rentals.
  `private` excludes external clouds. `cheapest` and `fastest` exclude
  unknown prices and times respectively. Time estimates include provisioning
  and use recent successful commands, so different workloads can skew them.
- Connect cloud accounts as a team administrator in Computer accounts.
  For providers needing multiple values, use the JSON fields in the key
  placeholder. Keep credentials out of conversation messages and commands.
  Each account starts with automatic suggestions off. An administrator
  can select it explicitly or enable suggestions in the form.
- The optional `limits.routing` object accepts `automatic`, `hourlyUsd`,
  `latencyMs` and `priority` (0–100, larger first). Price estimates cover
  the configured size. They do not enforce a billing cap. Set the allowed
  sizes only for providers supporting SDK presets. Use a single Beam
  account per backend process because its client shares configuration.

Disabling the routing switch stops new routed commands and SDK orders.
Keep the expiry worker and account credentials available to finish cleanup.
A reservation may count toward the running limit for up to 15 minutes.
If cleanup is pending, check the provider console and server logs before
ordering again. The server retries deletion and looks for a matching order
marker after a lost reply. If the provider failed before writing that marker,
an operator may need to reconcile the order in the provider console.
