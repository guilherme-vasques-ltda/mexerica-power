# Edit a rule

Use the ID and limits from GET. Create a JSON file with `scope` (`personal` or `team`), `title`, `content` and optional `enabled`. PATCH changes only the supplied fields. Use DELETE only for removal.

```bash
SCRIPT=skills/instructions/scripts/instructions-api.sh
bash "$SCRIPT" "$TEAM" POST '' @/tmp/instruction.json
bash "$SCRIPT" "$TEAM" PATCH "$INSTRUCTION_ID" '{"enabled":false}'
bash "$SCRIPT" "$TEAM" DELETE "$INSTRUCTION_ID"
```

Keep the confirmed wording. List again to verify.
