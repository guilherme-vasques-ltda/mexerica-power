import { HOST, HOST_RUN, HOST_UNIT } from './box-isolation-policy'

export const verifyLiveRuntime = [
  'import json, os, secrets, socket, stat, struct, sys',
  'path, expected_uid, supervisor = sys.argv[1:]',
  'uid, parent = int(expected_uid), int(supervisor)',
  'def require(value):',
  '    if not value: raise SystemExit(1)',
  'def check_parent(pid):',
  '    with open(f"/proc/{pid}/status", encoding="utf-8") as status:',
  '        require(any(line.split() == ["PPid:", str(parent)] for line in status))',
  'require(parent > 1 and uid > 0)',
  'info = os.lstat(path)',
  'require(stat.S_ISSOCK(info.st_mode) and stat.S_IMODE(info.st_mode) == 0o600 and info.st_uid == uid)',
  'challenge = secrets.token_hex(32)',
  'with socket.socket(socket.AF_UNIX) as peer:',
  '    peer.settimeout(2)',
  '    peer.connect(path)',
  '    pid, peer_uid, _ = struct.unpack("3i", peer.getsockopt(socket.SOL_SOCKET, socket.SO_PEERCRED, 12))',
  '    require(peer_uid == uid and pid > 1)',
  '    check_parent(pid)',
  '    peer.sendall(json.dumps({"version":1,"challenge":challenge}).encode() + b"\\n")',
  '    peer.shutdown(socket.SHUT_WR)',
  '    reply = peer.makefile("rb").read(513)',
  '    require(0 < len(reply) <= 512)',
  '    expected = {"version":1,"challenge":challenge,"hostPid":pid,"protected":True,"pi":True}',
  '    require(json.dumps(json.loads(reply), sort_keys=True) == json.dumps(expected, sort_keys=True))',
  '    check_parent(pid)',
]

export const liveRuntimeProof = [
  `supervisor=$(unit_prop ${HOST_UNIT} MainPID)`,
  `python3 -I -S - ${HOST_RUN}/engine-proof.sock "$(id -u ${HOST})" "$supervisor" <<'BOX_RUNTIME_PROOF'`,
  ...verifyLiveRuntime,
  'BOX_RUNTIME_PROOF',
  `[[ "$supervisor" == "$(unit_prop ${HOST_UNIT} MainPID)" ]]`,
]
