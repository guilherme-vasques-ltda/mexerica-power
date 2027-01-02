param([string]$saida)
Add-Type @"
using System; using System.Text; using System.Runtime.InteropServices; using System.Diagnostics; using System.IO; using System.Threading;
public static class Frente {
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint p);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("winmm.dll")] static extern uint timeBeginPeriod(uint p);
  public static void Olha(string saida) {
    timeBeginPeriod(1);
    var w = new StreamWriter(new FileStream(saida, FileMode.Append, FileAccess.Write, FileShare.ReadWrite)); w.AutoFlush = true;
    IntPtr antes = new IntPtr(-1);
    while (true) {
      var h = GetForegroundWindow();
      if (h != antes) {
        antes = h; uint pid; GetWindowThreadProcessId(h, out pid);
        var t = new StringBuilder(200); var c = new StringBuilder(200); GetWindowText(h, t, 200); GetClassName(h, c, 200);
        string nome = ""; try { nome = Process.GetProcessById((int)pid).ProcessName; } catch {}
        w.WriteLine(DateTime.UtcNow.ToString("HH:mm:ss.fff") + " FRENTE 0x" + h.ToInt64().ToString("x") + " " + pid + " " + nome + " [" + c + "] " + t);
      }
      Thread.Sleep(1);
    }
  }
}
"@
[Frente]::Olha($saida)
