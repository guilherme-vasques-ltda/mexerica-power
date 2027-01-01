DB="/Library/Application Support/com.apple.TCC/TCC.db"
for s in Accessibility ScreenCapture ListenEvent PostEvent; do sudo sqlite3 "$DB" "insert or replace into access(service,client,client_type,auth_value,auth_reason,auth_version,flags) values('kTCCService$s','computer.mexerica.desktop',0,2,4,1,0)"; done
sudo killall tccd 2>/dev/null; sleep 1; sudo sqlite3 "$DB" "select service,auth_value from access where client='computer.mexerica.desktop'"
osascript -e 'tell application "System Events" to get name of every process whose visible is true'
screencapture -x /tmp/s.png && ls -la /tmp/s.png; df -h / | tail -1; ls -la /tmp/*.log /tmp/main* /tmp/old.zip 2>/dev/null
