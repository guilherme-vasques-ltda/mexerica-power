# A real desktop? Notepad, a click and typing with SendInput, then the saved file and two pictures.
param([string]$Saida)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
Add-Type @'
using System; using System.Runtime.InteropServices; using System.Text;
public static class Hands {
  [StructLayout(LayoutKind.Sequential)] public struct MI { public int dx, dy; public uint data, flags, time; public IntPtr extra; }
  [StructLayout(LayoutKind.Sequential)] public struct KI { public ushort vk, scan; public uint flags, time; public IntPtr extra; }
  [StructLayout(LayoutKind.Explicit)] public struct U { [FieldOffset(0)] public MI mi; [FieldOffset(0)] public KI ki; }
  [StructLayout(LayoutKind.Sequential)] public struct INPUT { public uint type; public U u; }
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int l, t, r, b; }
  [DllImport("user32.dll", SetLastError=true)] static extern uint SendInput(uint n, INPUT[] i, int size);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  public static uint Click(int x, int y) {
    SetCursorPos(x, y);
    var a = new INPUT[2]; a[0].u.mi.flags = 2; a[1].u.mi.flags = 4;
    return SendInput(2, a, Marshal.SizeOf(typeof(INPUT)));
  }
  public static uint Type(string s) {
    var a = new INPUT[s.Length * 2];
    for (int i = 0; i < s.Length; i++) for (int k = 0; k < 2; k++) { a[2*i+k].type = 1; a[2*i+k].u.ki.scan = s[i]; a[2*i+k].u.ki.flags = (uint)(4 | (k == 1 ? 2 : 0)); }
    return SendInput((uint)a.Length, a, Marshal.SizeOf(typeof(INPUT)));
  }
  public static uint CtrlS() {
    var a = new INPUT[4]; ushort[] v = { 0x11, 0x53, 0x53, 0x11 };
    for (int i = 0; i < 4; i++) { a[i].type = 1; a[i].u.ki.vk = v[i]; a[i].u.ki.flags = (uint)(i > 1 ? 2 : 0); }
    return SendInput(4, a, Marshal.SizeOf(typeof(INPUT)));
  }
}
'@
function Shot($name) {
  $b = [System.Windows.Forms.SystemInformation]::VirtualScreen
  $i = New-Object System.Drawing.Bitmap $b.Width, $b.Height
  $g = [System.Drawing.Graphics]::FromImage($i); $g.CopyFromScreen($b.Location, [System.Drawing.Point]::Empty, $b.Size)
  $i.Save((Join-Path $Saida $name)); $colors = @{}
  for ($x = 0; $x -lt $b.Width; $x += 16) { for ($y = 0; $y -lt $b.Height; $y += 16) { $colors[$i.GetPixel($x, $y).ToArgb()] = 1 } }
  "picture $name $($b.Width)x$($b.Height), $($colors.Count) colors"
}
"session $((Get-Process -Id $PID).SessionId), interactive $([Environment]::UserInteractive)"
$file = Join-Path $env:RUNNER_TEMP 'tela.txt'; [IO.File]::WriteAllText($file, '')
[void][Diagnostics.Process]::Start((Join-Path $env:windir 'System32\notepad.exe'), $file)
foreach ($i in 1..60) { Start-Sleep -Milliseconds 250; $n = Get-Process notepad -ErrorAction SilentlyContinue | Where-Object MainWindowHandle -ne 0 | Select-Object -First 1; if ($n) { break } }
if (-not $n) { Shot '0-sem-janela.png'; Get-Process | Where-Object MainWindowHandle -ne 0 | Select-Object ProcessName, MainWindowTitle | Out-String; 'no Notepad window'; exit 1 }
Start-Sleep 1
$r = New-Object Hands+RECT; [void][Hands]::GetWindowRect($n.MainWindowHandle, [ref]$r)
"notepad window $($n.MainWindowHandle -ne 0), $($r.r - $r.l)x$($r.b - $r.t)"
Shot '1-bloco-de-notas.png'
"click: $([Hands]::Click(($r.l + $r.r) / 2, ($r.t + $r.b) / 2)) of 2 events"
Start-Sleep -Milliseconds 500
$t = New-Object System.Text.StringBuilder 200; [void][Hands]::GetWindowText([Hands]::GetForegroundWindow(), $t, 200); "in front: $t"
$want = 'Olá, tela de verdade 123'
"typed: $([Hands]::Type($want)) of $($want.Length * 2) events"
Start-Sleep -Milliseconds 700
"save: $([Hands]::CtrlS()) of 4 events"
Start-Sleep 1
Shot '2-digitado.png'
$got = [IO.File]::ReadAllText($file); "file has: '$got'"
Stop-Process -Id $n.Id -Force
if ($got -cne $want) { 'the text is not what was typed'; exit 1 }
exit 0
