using System;
using System.Drawing;
using System.IO;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows.Forms;

static class PreviewForm {
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] static extern void mouse_event(uint flags, uint x, uint y, uint data, UIntPtr extra);
  [DllImport("user32.dll")] static extern void keybd_event(byte key, byte scan, uint flags, UIntPtr extra);
  [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr context);

  [STAThread] static int Main(string[] args) {
    SetProcessDpiAwarenessContext(new IntPtr(-4));
    if (args[0] == "input") {
      if (GetForegroundWindow().ToInt64() != long.Parse(args[1])) return 1;
      var x = int.Parse(args[2]);
      var y = int.Parse(args[3]);
      if (!SetCursorPos(x, y)) return 1;
      mouse_event(2, 0, 0, 0, UIntPtr.Zero);
      try {
        if (args[4] == "drag") SetCursorPos(x + 26, y + 28);
        if (args[4] != "click") {
          for (var i = 0; i < 2; i++) {
            keybd_event(27, 0, 0, UIntPtr.Zero);
            keybd_event(27, 0, 2, UIntPtr.Zero);
            Thread.Sleep(45);
          }
        }
      } finally { mouse_event(4, 0, 0, 0, UIntPtr.Zero); }
      return 0;
    }
    var password = args[0] == "password";
    var full = args[0] == "full";
    var f = new Form {
      Text = "Demonstration " + args[0], Left = 140, Top = 165, Width = 480, Height = 280,
      BackColor = Color.Blue, StartPosition = FormStartPosition.Manual,
      FormBorderStyle = full ? FormBorderStyle.None : FormBorderStyle.Sizable,
      WindowState = full ? FormWindowState.Maximized : FormWindowState.Normal
    };
    var entry = new TextBox { Left = 22, Top = 22, Width = 118, UseSystemPasswordChar = password };
    if (password) entry.Text = "fixture-only";
    var button = new Button { Left = 130, Top = 90, Width = 120, Height = 42, Text = "Example" };
    f.Controls.Add(entry);
    f.Controls.Add(button);
    button.Click += delegate { File.AppendAllText(args[1] + ".click", "1"); };
    f.Shown += delegate {
      f.Activate();
      entry.Focus();
      var at = button.PointToScreen(new Point(48, 18));
      File.WriteAllText(args[1], String.Format("{0},{1},{2}", f.Handle.ToInt64(), at.X, at.Y));
    };
    Application.Run(f);
    return 0;
  }
}
