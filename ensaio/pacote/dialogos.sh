# Responde a janela de pasta do Mac com a pasta escrita em $1, enquanto a prova roda.
while true; do
  P=$(cat "$1")
  osascript - "$P" <<'AS' 2>&1 | grep -v '^nada$'
on run argv
  tell application "System Events"
    if not (exists process "Mexerica") then return "nada"
    tell process "Mexerica"
      set achou to false
      repeat with w in windows
        if (count of sheets of w) > 0 then set achou to true
        try
          if (value of attribute "AXSubrole" of w) is "AXDialog" and (value of attribute "AXIdentifier" of w) is "open-panel" then set achou to true
        end try
      end repeat
      if not achou then return "nada"
      set frontmost to true
    end tell
    delay 1
    keystroke "g" using {command down, shift down}
    delay 1.5
    keystroke (item 1 of argv)
    delay 1
    key code 36
    delay 1.5
    key code 36
    delay 2
    return "respondi a janela de pasta"
  end tell
end run
AS
  sleep 1
done
