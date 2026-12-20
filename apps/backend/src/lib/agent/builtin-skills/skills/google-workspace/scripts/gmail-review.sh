#!/usr/bin/env bash
# Proposes one new Gmail message for the conversation's owner to review, edit and send from
# the conversation panel in Mexerica Desktop (MEP-805). Nothing is sent here, and this script
# never falls back to sending directly: on any failure, nothing was sent.
# Reads {"recipient_email": …, "subject": …, "body": …} on stdin; prints no message text.
set -euo pipefail
if [ "$#" -ne 1 ]; then
  echo 'Usage: gmail-review.sh <teamId> < {"recipient_email":"…","subject":"…","body":"…"}' >&2
  exit 2
fi
base="${NUPHOS_BACKEND_URL:-${NUPHOS_API_URL:-}}"
if [[ -z "$base" ]]; then
  echo 'Set NUPHOS_BACKEND_URL or NUPHOS_API_URL to run the Google Workspace connector.' >&2
  exit 1
fi
if [[ -n "${OPENAB_CREDENTIALS_DIR:-}" ]]; then
  NUPHOS_TOKEN=$(cat "$OPENAB_CREDENTIALS_DIR/NUPHOS_TOKEN" 2>/dev/null || true)
  export NUPHOS_TOKEN
fi
if [ -z "${NUPHOS_TOKEN:-}" ]; then
  echo "NUPHOS_TOKEN is not set; this only works inside a Mexerica agent conversation" >&2
  exit 1
fi

team_enc="$(python3 -c 'import sys, urllib.parse; print(urllib.parse.quote(sys.argv[1], safe=""))' "$1")"
# One id per message: retrying the same message reuses it with GMAIL_REVIEW_REQUEST_ID.
request_id="${GMAIL_REVIEW_REQUEST_ID:-$(python3 -c 'import uuid; print(uuid.uuid4())')}"
# The message comes on stdin and goes to curl on stdin, never in a command line.
payload="$(python3 -c '
import json, sys
try:
    message = json.load(sys.stdin)
except ValueError:
    sys.exit("The message on stdin is not JSON")
fields = ("recipient_email", "subject", "body")
if not isinstance(message, dict) or sorted(message) != sorted(fields) or not all(isinstance(message[f], str) for f in fields):
    sys.exit("The message must be exactly recipient_email, subject and body, as text")
request = {"requestId": sys.argv[1], **{f: message[f] for f in fields}}
if sys.argv[2]:
    request["connectionId"] = sys.argv[2]
print(json.dumps(request))
' "$request_id" "${GOOGLE_CONNECTION_ID:-}")"

answer="$(mktemp)"
trap 'rm -f "$answer"' EXIT
status="$(curl -sS --max-time 60 -o "$answer" -w '%{http_code}' \
  -H @<(printf 'Authorization: Bearer %s\n' "${NUPHOS_TOKEN}") \
  -H "Content-Type: application/json" \
  --data-binary @- \
  "${base%/}/teams/${team_enc}/composio/gmail-reviews" <<<"$payload")" || status=000

python3 -c '
import json, sys
status, path, request_id = sys.argv[1], sys.argv[2], sys.argv[3]
try:
    with open(path) as f:
        answer = json.load(f)
except (OSError, ValueError):
    answer = {}
# A replay of the same request answers with the proposal as it is now.
OUTCOMES = {
    "sent": "A revisão %s já foi aprovada e o e-mail foi enviado. Não envie de novo.",
    "executing": "A revisão %s já foi aprovada e o envio está em andamento. Não envie de novo.",
    "unknown": "Não foi possível confirmar se o e-mail da revisão %s foi enviado. Não envie de novo; peça ao dono para conferir a pasta Enviados do Gmail.",
    "rejected": "O dono recusou a revisão %s. Nada foi enviado. Não envie por outro caminho.",
    "expired": "A revisão %s expirou sem decisão. Nada foi enviado. Para tentar de novo, faça uma nova proposta (sem GMAIL_REVIEW_REQUEST_ID).",
    "stale": "A conta ou a ação mudou e a revisão %s foi encerrada. Nada foi enviado. Para tentar de novo, faça uma nova proposta (sem GMAIL_REVIEW_REQUEST_ID).",
    "failed_before_send": "A conta não pôde ser conferida e a revisão %s foi encerrada. Nada foi enviado. Para tentar de novo, faça uma nova proposta (sem GMAIL_REVIEW_REQUEST_ID).",
}
if status == "202":
    # Accepted: a new proposal, or the same request again, as it is now. Anything this
    # script cannot read may already have been sent, so it is never retried.
    approval = answer.get("approvalId") if isinstance(answer, dict) else None
    state = answer.get("status") if isinstance(answer, dict) else None
    if isinstance(approval, str) and state == "pending":
        print("Aguardando revisão no Desktop: proposta %s criada (expira em %s). Nada foi enviado ainda: o dono revisa, pode editar o assunto e o corpo, e decide no painel da conversa." % (approval, answer.get("expiresAt", "?")))
        sys.exit(0)
    if isinstance(approval, str) and isinstance(state, str) and state in OUTCOMES:
        print(OUTCOMES[state] % approval)
        sys.exit(0)
    print("A resposta da revisão não pôde ser lida. Não envie de novo nem por outro caminho; peça ao dono para conferir o painel da conversa.", file=sys.stderr)
    sys.exit(1)
import re
error = answer.get("error") if isinstance(answer, dict) else None
code = error.get("code") if isinstance(error, dict) else None
# Only a code the server could have written; never its free text.
if not isinstance(code, str) or not re.fullmatch(r"[a-z][a-z0-9_]{0,63}", code):
    code = "unknown"
print("A revisão não foi criada (HTTP %s, %s). Nada foi enviado. Não envie por outro caminho; para tentar de novo a mesma mensagem, use GMAIL_REVIEW_REQUEST_ID=%s." % (status, code, request_id), file=sys.stderr)
sys.exit(1)
' "$status" "$answer" "$request_id"
