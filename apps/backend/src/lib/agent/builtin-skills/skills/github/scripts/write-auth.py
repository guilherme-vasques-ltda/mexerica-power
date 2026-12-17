#!/usr/bin/env python3
# Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
"""Purge persisted github.com write tokens from gh's session config without touching other hosts (MEP-900)."""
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


def remove_github_entry(hosts_path: Path) -> None:
    if not hosts_path.exists():
        return
    existing = hosts_path.read_text()
    if existing.lstrip().startswith("{"):
        hosts = json.loads(existing)
        if not isinstance(hosts, dict):
            raise SystemExit("Unsupported gh hosts.yml format; refusing to overwrite it")
        hosts.pop("github.com", None)
        output = json.dumps(hosts, indent=2) + "\n"
    else:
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
        output = "".join(kept).rstrip() + "\n" if kept else ""
    fd, temporary = tempfile.mkstemp(prefix=".mexerica-auth-", dir=hosts_path.parent)
    try:
        with os.fdopen(fd, "w") as stream:
            stream.write(output)
        os.replace(temporary, hosts_path)
    finally:
        if os.path.exists(temporary):
            os.unlink(temporary)


remove_github_entry(target)
if not purge_only:
    raise SystemExit(
        "Raw GitHub write bearer tokens are never persisted to hosts.yml (MEP-900). "
        "Use POST /teams/<teamId>/personal-credentials/github/write instead."
    )
