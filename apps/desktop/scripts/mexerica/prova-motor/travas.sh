R='/tmp/repeat'; C="Google Chrome"; X=104; Y=232
op(){ open -a "$C" "file:///tmp/$1.html"; sleep 2.5; }
n(){ osascript -e 'tell application "Google Chrome" to get title of active tab of window 1' >/dev/null; }
op lista; echo "A list of 40:"; $R "$C" $X $Y 24 60 30 /tmp/gA.json; screencapture -x /tmp/gA.png
op apagar; echo "B one of the four says Apagar:"; $R "$C" $X $Y 24 10 10 /tmp/gB.json; screencapture -x /tmp/gB.png
op lista; echo "C person moves the mouse:"; (sleep 2; /tmp/cg move 500 600) & $R "$C" $X $Y 24 60 30 /tmp/gC.json; wait
op lista; echo "D flat sample:"; $R "$C" 500 640 24 60 30 /tmp/gD.json
op lista; echo "E another app comes in front:"; (sleep 1.5; open -a Calculator) & $R "$C" $X $Y 24 60 30 /tmp/gE.json; wait; screencapture -x /tmp/gE.png; pkill -x Calculator
op lista; echo "F limit of 5:"; $R "$C" $X $Y 24 5 30 /tmp/gF.json; screencapture -x /tmp/gF.png
