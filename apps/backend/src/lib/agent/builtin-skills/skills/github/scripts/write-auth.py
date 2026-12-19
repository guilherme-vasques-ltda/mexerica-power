#!/usr/bin/env python3
# Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
"""Manage github.com auth in gh's session config without touching other hosts or keychains (MEP-900)."""
import json
import os
import re
import sys
import tempfile
from pathlib import Path

args = sys.argv[1:]
purge_only = False
if args and args[0] == "--purge":
    purge_only = True
    args = args[1:]

if len(args) != 1:
    raise SystemExit("Usage: write-auth.py [--purge] <gh-config-dir>")

config_dir = Path(args[0])
target = config_dir / "hosts.yml"


def strip_github_lines(existing: str) -> str:
    lines = existing.splitlines(keepends=True)
    kept = []
    in_github = False
    for line in lines:
        if line.strip() and not line[0].isspace() and not line.startswith("#"):
            match = re.fullmatch(
                r'''(?:([\w.-]+)|"([\w.-]+)"|'([\w.-]+)'):[ \t]*(?:#.*)?\n?''', line
            )
            if line.startswith("github.com: {"):
                in_github = True
                continue
            if not match:
                raise SystemExit("Unsupported gh hosts.yml format; refusing to overwrite it")
            in_github = next(value for value in match.groups() if value) == "github.com"
        if not in_github:
            kept.append(line)
    return "".join(kept).rstrip() + "\n" if kept else ""


def write_atomic(hosts_path: Path, output: str) -> None:
    fd, temporary = tempfile.mkstemp(prefix=".mexerica-auth-", dir=hosts_path.parent)
    try:
        os.chmod(temporary, 0o600)
        with os.fdopen(fd, "w") as stream:
            stream.write(output)
        os.replace(temporary, hosts_path)
    finally:
        if os.path.exists(temporary):
            os.unlink(temporary)


if purge_only:
    if not target.exists():
        sys.exit(0)
    existing = target.read_text()
    if existing.lstrip().startswith("{"):
        hosts = json.loads(existing)
        if not isinstance(hosts, dict):
            raise SystemExit("Unsupported gh hosts.yml format; refusing to overwrite it")
        hosts.pop("github.com", None)
        output = json.dumps(hosts, indent=2) + "\n"
    else:
        output = strip_github_lines(existing)
    write_atomic(target, output)
    sys.exit(0)

credential = json.load(sys.stdin)
token = credential.get("token")
if not isinstance(token, str) or not token:
    raise SystemExit("Nuphos backend returned no GitHub installation token")
actor = credential.get("actor")
if isinstance(actor, dict) and actor.get("kind") == "personal":
    raise SystemExit(
        "Raw personal GitHub bearer tokens are never persisted to hosts.yml (MEP-900). "
        "Use POST /teams/<teamId>/personal-credentials/github/read or /write instead."
    )

# Installation tokens have no human /user identity. Use the conventional Git
# token username rather than pretending that the installation owner is a user.
entry = {
    "user": "x-access-token",
    "oauth_token": token,
    "git_protocol": "https",
    "users": {"x-access-token": {"oauth_token": token}},
}

# A fresh session uses the multi-account schema so gh 2.x skips /user lookups.
try:
    config_fd = os.open(target.parent / "config.yml", os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
except FileExistsError:
    pass
else:
    with os.fdopen(config_fd, "w") as config:
        config.write('version: "1"\n')

existing = target.read_text() if target.exists() else ""
if existing.lstrip().startswith("{"):
    hosts = json.loads(existing)
    if not isinstance(hosts, dict):
        raise SystemExit("Unsupported gh hosts.yml format; refusing to overwrite it")
    hosts["github.com"] = entry
    output = json.dumps(hosts, indent=2) + "\n"
else:
    output = strip_github_lines(existing)
    output += "github.com: " + json.dumps(entry) + "\n"

write_atomic(target, output)
