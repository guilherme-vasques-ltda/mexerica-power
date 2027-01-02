// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Skyberga's native side on Windows: the input guard, the window in front and the executor, with the
// same messages as skyberga-guard.swift and skyberga-executor.swift. Compiled with the C# 5 compiler
// that Windows ships, so it needs no other toolchain. Places are physical pixels.
using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Automation;
using System.Windows.Automation.Text;
using Fields = System.Collections.Generic.Dictionary<string, object>;
using Rect = System.Windows.Rect;

static class Native {
  [StructLayout(LayoutKind.Sequential)] public struct Point { public int X, Y; }
  [StructLayout(LayoutKind.Sequential)] public struct Box { public int Left, Top, Right, Bottom; }
  [StructLayout(LayoutKind.Sequential)] public struct KeyHook { public uint Key, Scan, Flags, Time; public IntPtr Extra; }
  [StructLayout(LayoutKind.Sequential)] public struct MouseHook { public Point At; public uint Data, Flags, Time; public IntPtr Extra; }
  [StructLayout(LayoutKind.Sequential)] public struct Message { public IntPtr Window; public uint Kind; public IntPtr W, L; public uint Time; public Point At; }
  [StructLayout(LayoutKind.Sequential)] public struct MouseInput { public int X, Y; public uint Data, Flags, Time; public IntPtr Extra; }
  [StructLayout(LayoutKind.Sequential)] public struct KeyInput { public ushort Key, Scan; public uint Flags, Time; public IntPtr Extra; }
  [StructLayout(LayoutKind.Explicit)] public struct InputBody { [FieldOffset(0)] public MouseInput Mouse; [FieldOffset(0)] public KeyInput Key; }
  [StructLayout(LayoutKind.Sequential)] public struct Input { public uint Kind; public InputBody Body; }
  [StructLayout(LayoutKind.Sequential)] public struct ProcessInfo { public IntPtr A, B, C, D, Id, Parent; }
  [StructLayout(LayoutKind.Sequential)] public struct LastInput { public uint Size, Time; }
  public delegate IntPtr Hook(int code, IntPtr kind, IntPtr data);

  [DllImport("user32.dll")] public static extern bool SetProcessDpiAwarenessContext(IntPtr value);
  [DllImport("user32.dll")] public static extern IntPtr SetWindowsHookEx(int kind, Hook hook, IntPtr module, uint thread);
  [DllImport("user32.dll")] public static extern IntPtr CallNextHookEx(IntPtr hook, int code, IntPtr kind, IntPtr data);
  [DllImport("user32.dll")] public static extern int GetMessage(out Message message, IntPtr window, uint from, uint to);
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] public static extern IntPtr GetModuleHandle(string name);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr window, out Box bounds);
  [DllImport("user32.dll")] public static extern bool GetWindowDisplayAffinity(IntPtr window, out uint affinity);
  [DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr window, IntPtr dc, uint flags);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr window);
  [DllImport("user32.dll")] public static extern bool AllowSetForegroundWindow(int pid);
  [DllImport("user32.dll")] public static extern bool GetLastInputInfo(ref LastInput input);
  [DllImport("user32.dll")] public static extern IntPtr WindowFromPoint(Point at);
  [DllImport("user32.dll")] public static extern IntPtr GetMenu(IntPtr window);
  [DllImport("user32.dll")] public static extern IntPtr GetSubMenu(IntPtr menu, int at);
  [DllImport("user32.dll")] public static extern int GetMenuItemCount(IntPtr menu);
  [DllImport("user32.dll")] public static extern uint GetMenuItemID(IntPtr menu, int at);
  [DllImport("user32.dll")] public static extern uint GetMenuState(IntPtr menu, uint at, uint by);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetMenuString(IntPtr menu, uint at, StringBuilder text, int size, uint by);
  [DllImport("user32.dll")] public static extern IntPtr SendMessageTimeout(IntPtr window, uint kind, IntPtr w, IntPtr l, uint flags, uint ms, out IntPtr result);
  [DllImport("user32.dll")] public static extern IntPtr GetTopWindow(IntPtr window);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr window, int how);
  [DllImport("user32.dll")] public static extern IntPtr GetAncestor(IntPtr window, uint kind);
  [DllImport("user32.dll")] public static extern IntPtr GetWindow(IntPtr window, uint kind);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr window);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr window);
  [DllImport("user32.dll")] public static extern int GetWindowLong(IntPtr window, int index);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr window, out int pid);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr window, StringBuilder text, int size);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetClassName(IntPtr window, StringBuilder text, int size);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern IntPtr FindWindowEx(IntPtr parent, IntPtr after, string kind, string title);
  [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr window, uint kind, IntPtr w, IntPtr l);
  [DllImport("user32.dll", SetLastError = true)] public static extern uint SendInput(uint count, Input[] inputs, int size);
  [DllImport("user32.dll")] public static extern short GetAsyncKeyState(int key);
  [DllImport("user32.dll")] public static extern int GetSystemMetrics(int index);
  [DllImport("user32.dll")] public static extern IntPtr OpenInputDesktop(uint flags, bool inherit, uint access);
  [DllImport("user32.dll")] public static extern bool CloseDesktop(IntPtr desktop);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern bool GetUserObjectInformation(IntPtr item, int index, StringBuilder text, int size, out int needed);
  [DllImport("dwmapi.dll")] public static extern int DwmGetWindowAttribute(IntPtr window, int index, out Box value, int size);
  [DllImport("dwmapi.dll")] public static extern int DwmGetWindowAttribute(IntPtr window, int index, out int value, int size);
  [DllImport("kernel32.dll")] public static extern IntPtr OpenProcess(uint access, bool inherit, int pid);
  [DllImport("kernel32.dll")] public static extern bool CloseHandle(IntPtr handle);
  [DllImport("kernel32.dll")] public static extern bool TerminateProcess(IntPtr process, uint code);
  [DllImport("kernel32.dll")] public static extern uint WaitForSingleObject(IntPtr handle, uint ms);
  [DllImport("kernel32.dll")] public static extern bool GetProcessTimes(IntPtr process, out long start, out long exit, out long kernel, out long user);
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] public static extern bool QueryFullProcessImageName(IntPtr process, uint flags, StringBuilder text, ref int size);
  [DllImport("ntdll.dll")] public static extern int NtQueryInformationProcess(IntPtr process, int kind, ref ProcessInfo info, int size, out int read);
}

/** One running process, told apart from a later one with the same number. */
sealed class Program : IDisposable {
  public readonly int Pid;
  public readonly long Started;
  public readonly int Parent;
  public readonly string Path;
  readonly IntPtr handle;

  Program(int pid, IntPtr handle, long started, int parent, string path) {
    Pid = pid; this.handle = handle; Started = started; Parent = parent; Path = path;
  }

  public static Program Find(int pid, bool stop = false) {
    // PROCESS_QUERY_LIMITED_INFORMATION and SYNCHRONIZE, with PROCESS_TERMINATE for the executor.
    var handle = Native.OpenProcess(0x1000u | 0x100000u | (stop ? 1u : 0u), false, pid);
    if (handle == IntPtr.Zero) return null;
    long started, exit, kernel, user;
    var info = new Native.ProcessInfo();
    int read;
    var path = new StringBuilder(1024);
    var size = path.Capacity;
    if (!Native.GetProcessTimes(handle, out started, out exit, out kernel, out user) ||
        Native.WaitForSingleObject(handle, 0) == 0 ||
        Native.NtQueryInformationProcess(handle, 0, ref info, Marshal.SizeOf(info), out read) != 0 ||
        !Native.QueryFullProcessImageName(handle, 0, path, ref size)) {
      Native.CloseHandle(handle);
      return null;
    }
    return new Program(pid, handle, started, (int)info.Parent, path.ToString());
  }

  public bool Alive { get { return Native.WaitForSingleObject(handle, 0) != 0; } }
  public void Stop() { Native.TerminateProcess(handle, 1); }
  public string StartTime { get { return (Started >> 32) + ":" + (Started & 0xffffffffL); } }
  public void Dispose() { Native.CloseHandle(handle); }
}

static class Tools {
  public static readonly JavaScriptSerializer Json = new JavaScriptSerializer { MaxJsonLength = 1 << 24 };
  public static readonly int Owner = OwnParent();
  static readonly object output = new object();

  static int OwnParent() {
    using (var self = Program.Find(Process.GetCurrentProcess().Id)) return self == null ? 0 : self.Parent;
  }
  public static long Now() { return (long)(Stopwatch.GetTimestamp() * (1000.0 / Stopwatch.Frequency)); }
  public static long NowNs() { return (long)(Stopwatch.GetTimestamp() * (1e9 / Stopwatch.Frequency)); }
  public static void Print(object value) {
    lock (output) { Console.Out.Write(Json.Serialize(value) + "\n"); Console.Out.Flush(); }
  }
  public static T Get<T>(Fields from, string name, T other) {
    object value;
    if (from == null || !from.TryGetValue(name, out value) || value == null) return other;
    try {
      return value is T ? (T)value : (T)Convert.ChangeType(value, typeof(T), CultureInfo.InvariantCulture);
    } catch (Exception) { return other; }
  }
  public static string Text(Fields from, string name) { return Get<string>(from, name, null); }
  public static Rect? Bounds(Fields from) {
    double w = Get(from, "width", 0.0), h = Get(from, "height", 0.0);
    return w > 0 && h > 0 ? new Rect(Get(from, "x", 0.0), Get(from, "y", 0.0), w, h) : (Rect?)null;
  }
  public static bool Near(Rect a, Rect b) {
    return Math.Abs(a.X - b.X) <= 2 && Math.Abs(a.Y - b.Y) <= 2 &&
      Math.Abs(a.Width - b.Width) <= 2 && Math.Abs(a.Height - b.Height) <= 2;
  }
  public static string Hash(string text) {
    if (string.IsNullOrEmpty(text)) return null;
    using (var sha = SHA256.Create())
      return string.Concat(sha.ComputeHash(new UTF8Encoding(false).GetBytes(text)).Select(b => b.ToString("x2")));
  }
}

static class Windows {
  const int Topmost = 8, ToolWindow = 0x80;

  public static int PidOf(IntPtr window) { int pid; Native.GetWindowThreadProcessId(window, out pid); return pid; }
  static string Kind(IntPtr window) { var text = new StringBuilder(256); Native.GetClassName(window, text, 256); return text.ToString(); }
  public static bool IsDialog(IntPtr window) { return Kind(window) == "#32770"; }
  public static string Title(IntPtr window) { var text = new StringBuilder(1024); Native.GetWindowText(window, text, 1024); return text.ToString(); }
  public static IntPtr At(int x, int y) {
    return Native.GetAncestor(Native.WindowFromPoint(new Native.Point { X = x, Y = y }), 2);
  }
  /** What is seen of the window, without the invisible border around it. */
  public static Rect? Frame(IntPtr window) {
    Native.Box box;
    if (!Native.IsWindowVisible(window) || Native.IsIconic(window) ||
        Native.DwmGetWindowAttribute(window, 9, out box, Marshal.SizeOf(typeof(Native.Box))) != 0 ||
        box.Right <= box.Left || box.Bottom <= box.Top) return null;
    return new Rect(box.Left, box.Top, box.Right - box.Left, box.Bottom - box.Top);
  }
  static bool Shell(IntPtr window) {
    var kind = Kind(window);
    return kind == "Progman" || kind == "WorkerW" || kind == "Shell_TrayWnd" || kind == "Shell_SecondaryTrayWnd";
  }
  /** Skyberga's own bar takes the keyboard while the person writes in it, and never the place of the app under it. */
  public static bool Bar(IntPtr window) {
    var style = Native.GetWindowLong(window, -20);
    return PidOf(window) == Tools.Owner && (style & Topmost) != 0;
  }
  static bool Cloaked(IntPtr window) {
    int cloaked;
    return Native.DwmGetWindowAttribute(window, 14, out cloaked, 4) == 0 && cloaked != 0;
  }
  public static IntPtr Front() {
    var front = Native.GetForegroundWindow();
    if (front == IntPtr.Zero) return front;
    return Bar(front) ? First(Native.GetWindow(front, 2)) : Shell(front) ? IntPtr.Zero : front;
  }
  /** The first ordinary window from this one down. */
  static IntPtr First(IntPtr from) {
    for (var next = from; next != IntPtr.Zero; next = Native.GetWindow(next, 2)) {
      if ((Native.GetWindowLong(next, -20) & (Topmost | ToolWindow)) != 0 || Cloaked(next) ||
          Frame(next) == null) continue;
      return Shell(next) ? IntPtr.Zero : next;
    }
    return IntPtr.Zero;
  }
  /** Windows lets a program change the window in front only right after an input of its own. */
  public static bool Raise(IntPtr window) {
    if (Native.GetForegroundWindow() == window) return true;
    Send.Nudge();
    Native.SetForegroundWindow(window);
    for (var i = 0; i < 15 && Native.GetForegroundWindow() != window; i++) Thread.Sleep(10);
    return Native.GetForegroundWindow() == window;
  }
  /** The keyboard goes back to the app under the bar, unless the person already took it somewhere else. */
  public static bool GiveBack() {
    var front = Native.GetForegroundWindow();
    if (front != IntPtr.Zero && !Shell(front) && !Bar(front)) return true;
    var under = First(Native.GetTopWindow(IntPtr.Zero));
    return under == IntPtr.Zero || Raise(under);
  }
  static string NameOf(string path) {
    try {
      var name = FileVersionInfo.GetVersionInfo(path).FileDescription;
      if (!string.IsNullOrWhiteSpace(name)) return name.Trim();
    } catch (Exception) { }
    return FileOf(path);
  }
  public static string FileOf(string path) { return Path.GetFileNameWithoutExtension(path).ToLowerInvariant(); }
  /** The first window of an app already open, by its file or by the name it shows. */
  public static IntPtr Of(string file, string name) {
    for (var next = Native.GetTopWindow(IntPtr.Zero); next != IntPtr.Zero; next = Native.GetWindow(next, 2)) {
      if (!Native.IsWindowVisible(next) || (Native.GetWindowLong(next, -20) & (Topmost | ToolWindow)) != 0 ||
          Cloaked(next) || Shell(next) || Title(next) == "") continue;
      using (var app = AppOf(next))
        if (app != null && (file != "" ? FileOf(app.Path) == file : string.Equals(NameOf(app.Path), name, StringComparison.CurrentCultureIgnoreCase))) return next;
    }
    return IntPtr.Zero;
  }
  static uint? LastInput() {
    var sample = new Native.LastInput { Size = (uint)Marshal.SizeOf(typeof(Native.LastInput)) };
    return Native.GetLastInputInfo(ref sample) ? (uint?)sample.Time : null;
  }
  public static Fields EdgeContext() {
    var front = Native.GetForegroundWindow();
    var input = LastInput();
    if (front == IntPtr.Zero || !input.HasValue || Tools.Owner <= 1) return null;
    var pid = PidOf(front);
    using (var app = Program.Find(pid)) {
      if (app == null) return null;
      Native.AllowSetForegroundWindow(Tools.Owner);
      return new Fields {
        { "front", front.ToInt64() }, { "pid", pid }, { "start", app.StartTime }, { "input", input.Value },
        { "since", DateTime.UtcNow.ToFileTimeUtc().ToString(CultureInfo.InvariantCulture) },
      };
    }
  }
  public static bool FocusEdge(Fields request) {
    var path = Tools.Text(request, "path");
    var front = new IntPtr(Tools.Get(request, "front", 0L));
    var pid = Tools.Get(request, "pid", 0);
    var input = Tools.Get(request, "input", uint.MaxValue);
    var since = Tools.Get(request, "since", 0L);
    var until = Tools.Now() + 6000;
    if (string.IsNullOrEmpty(path) || !Path.IsPathRooted(path) || FileOf(path) != "msedge" ||
        front == IntPtr.Zero || pid <= 1 || since <= 0) return false;
    using (var previous = Program.Find(pid)) {
      if (previous == null || previous.StartTime != Tools.Text(request, "start")) return false;
      while (Tools.Now() < until && previous.Alive && LastInput() == input) {
        var edge = IntPtr.Zero;
        for (var next = Native.GetTopWindow(IntPtr.Zero); next != IntPtr.Zero; next = Native.GetWindow(next, 2)) {
          if (Kind(next) != "Chrome_WidgetWin_1" || Native.GetWindow(next, 4) != IntPtr.Zero ||
              (Native.GetWindowLong(next, -20) & (Topmost | ToolWindow)) != 0 || Cloaked(next) ||
              Frame(next) == null || Title(next) == "") continue;
          using (var app = Program.Find(PidOf(next))) {
            if (app == null || app.Started < since || !string.Equals(app.Path, path, StringComparison.OrdinalIgnoreCase)) continue;
          }
          if (edge != IntPtr.Zero) return false;
          edge = next;
        }
        var now = Native.GetForegroundWindow();
        if (edge != IntPtr.Zero && now == edge) return true;
        if (now != front || PidOf(front) != pid || LastInput() != input) return false;
        if (edge != IntPtr.Zero) {
          using (var app = Program.Find(PidOf(edge))) {
            if (app == null || app.Started < since || !string.Equals(app.Path, path, StringComparison.OrdinalIgnoreCase)) return false;
            return Native.SetForegroundWindow(edge) && Native.GetForegroundWindow() == edge;
          }
        }
        Thread.Sleep(100);
      }
      return false;
    }
  }
  /** Store apps draw inside a frame of the system: the app is the one inside it. */
  public static Program AppOf(IntPtr window) {
    var program = Program.Find(PidOf(window));
    if (program == null || !program.Path.EndsWith("\\ApplicationFrameHost.exe", StringComparison.OrdinalIgnoreCase)) return program;
    program.Dispose();
    var inside = Native.FindWindowEx(window, IntPtr.Zero, "Windows.UI.Core.CoreWindow", null);
    return inside == IntPtr.Zero ? null : Program.Find(PidOf(inside));
  }

  public static Fields Surface(int pid, long id, string pageApps) {
    var window = id > 0 ? new IntPtr(id) : Front();
    if (window == IntPtr.Zero || (pid > 0 && PidOf(window) != pid)) return null;
    var frame = Frame(window);
    if (frame == null) return null;
    using (var app = AppOf(window)) {
      if (app == null) return null;
      var host = PidOf(window);
      var file = FileOf(app.Path);
      var name = NameOf(app.Path);
      var title = Title(window);
      string started;
      using (var owner = Program.Find(host)) {
        if (owner == null) return null;
        started = owner.StartTime;
      }
      var place = frame.Value;
      var result = new Fields {
        { "appPid", host }, { "windowId", window.ToInt64() }, { "appName", name }, { "bundleId", file },
        { "windowTitle", title }, { "identity", host + ":" + started + ":" + window.ToInt64() + ":" + title },
        { "startTime", started }, { "focused", window == Front() },
        { "windowFrame", new Fields { { "x", place.X }, { "y", place.Y }, { "width", place.Width }, { "height", place.Height } } },
      };
      if (pageApps != null && (Regex.IsMatch(file, pageApps, RegexOptions.IgnoreCase) || Regex.IsMatch(name, pageApps, RegexOptions.IgnoreCase))) {
        bool late, takesExecution;
        var count = 0;
        string stepTab = null;
        Action<AutomationElement, Uri> located = null;
        if (file == "msedge") located = (item, url) => {
          count++;
          try { stepTab = PageTab(item.GetCachedPropertyValue(AutomationElement.RuntimeIdProperty) as int[], url); }
          catch (Exception) { stepTab = null; }
        };
        var pages = Pages(window, out late, out takesExecution, located);
        if (pages != null) {
          result["pages"] = pages;
          if (count == 1 && stepTab != null) result["stepTab"] = stepTab;
          if (takesExecution) result["pageTakesExecution"] = true;
        }
        else if (late) result["pageTimedOut"] = true;
      }
      return result;
    }
  }

  static List<IntPtr> Inside(IntPtr window, string kind) {
    var found = new List<IntPtr>();
    for (var next = Native.FindWindowEx(window, IntPtr.Zero, null, null); next != IntPtr.Zero; next = Native.FindWindowEx(window, next, null, null)) {
      if (!Native.IsWindowVisible(next)) continue;
      if (Kind(next) == kind) found.Add(next);
      found.AddRange(Inside(next, kind));
    }
    return found;
  }
  /** The pages of a browser window as origins only: never a path, a query, a title or page text. */
  static string[] Pages(IntPtr window, out bool late, out bool takesExecution, Action<AutomationElement, Uri> located = null) {
    late = false;
    takesExecution = false;
    var until = Tools.Now() + 300;
    var found = new SortedSet<string>();
    var execution = false;
    try {
      var cache = new CacheRequest { TreeScope = TreeScope.Element };
      cache.Add(AutomationElement.ControlTypeProperty);
      cache.Add(ValuePattern.Pattern);
      cache.Add(ValuePattern.ValueProperty);
      cache.Add(AutomationElement.BoundingRectangleProperty);
      if (located != null) cache.Add(AutomationElement.RuntimeIdProperty);
      Func<AutomationElement, bool> read = item => {
        object pattern;
        if (!item.TryGetCachedPattern(ValuePattern.Pattern, out pattern)) return false;
        Uri url;
        if (!Uri.TryCreate(((ValuePattern)pattern).Cached.Value, UriKind.Absolute, out url)) return false;
        if (!execution) execution = PageTakesExecution(url);
        found.Add(Origin(url));
        if (located != null) located(item, url);
        return true;
      };
      using (cache.Activate()) {
        // Chrome, Edge and the like draw each page in a window of its own, much faster to ask than to look for.
        // They count only when they fill most of the browser, so a side panel never speaks for the page.
        var pages = Inside(window, "Chrome_RenderWidgetHostHWND").Select(AutomationElement.FromHandle).ToList();
        var whole = Frame(window) ?? Rect.Empty;
        if (!whole.IsEmpty && pages.All(item => item.Cached.ControlType == ControlType.Document && !item.Cached.BoundingRectangle.IsEmpty) &&
            pages.Sum(item => item.Cached.BoundingRectangle.Width * item.Cached.BoundingRectangle.Height) > whole.Width * whole.Height / 2) {
          if (!pages.All(read)) return null;
          takesExecution = execution;
          return found.ToArray();
        }
        var queue = new Queue<AutomationElement>();
        queue.Enqueue(AutomationElement.FromHandle(window));
        while (queue.Count > 0) {
          if (Tools.Now() > until) { late = true; return null; }
          foreach (AutomationElement item in queue.Dequeue().FindAll(TreeScope.Children, Condition.TrueCondition)) {
            if (item.Cached.ControlType != ControlType.Document) { queue.Enqueue(item); continue; }
            if (!read(item)) return null;
          }
        }
      }
    } catch (Exception) { return null; }
    takesExecution = execution;
    return found.Count == 0 ? null : found.ToArray();
  }

  static string PageTab(int[] runtime, Uri url) {
    if (runtime == null || runtime.Length == 0) return null;
    return "win32-edge:" + Tools.Hash(string.Join(",", runtime)) + ":" + Tools.Hash(url.AbsoluteUri);
  }
  public static Fields Headings(int pid, long id) {
    var window = new IntPtr(id);
    if (pid <= 1 || PidOf(window) != pid || Front() != window) return null;
    using (var owner = Program.Find(pid))
      if (owner == null || FileOf(owner.Path) != "msedge") return null;
    try {
      var until = Tools.Now() + 600;
      var page = HeadingPage(window);
      var address = HeadingAddress(page);
      Uri url;
      if (!Uri.TryCreate(address, UriKind.Absolute, out url) || (url.Scheme != "http" && url.Scheme != "https")) return null;
      if (page.FindFirst(TreeScope.Descendants, new PropertyCondition(AutomationElement.IsPasswordProperty, true)) != null) return null;
      var runtime = page.GetRuntimeId();
      var title = page.Current.Name;
      if (runtime == null || runtime.Length == 0 || string.IsNullOrWhiteSpace(title) || title.Length > 512) return null;
      var level = AutomationElementIdentifiers.HeadingLevelProperty;
      if (level == null) return null;
      var queue = new Queue<AutomationElement>();
      var titles = new List<string>();
      var names = new List<KeyValuePair<string, Rect>>();
      var fields = new List<KeyValuePair<string, Rect>>();
      var captions = new List<Fields>();
      var viewport = page.Current.BoundingRectangle;
      var checkedNodes = 0;
      queue.Enqueue(page);
      while (queue.Count > 0) {
        if (Tools.Now() > until || ++checkedNodes > 250) return null;
        foreach (AutomationElement item in queue.Dequeue().FindAll(TreeScope.Children, Condition.TrueCondition)) {
          if (Tools.Now() > until || queue.Count > 250) return null;
          var info = item.Current;
          var role = info.ControlType;
          if (info.IsPassword) return null;
          if (info.IsOffscreen) continue;
          var frame = info.BoundingRectangle;
          var visible = !frame.IsEmpty && frame.Width > 0 && frame.Height > 0 && frame.IntersectsWith(viewport);
          object pattern;
          var writable = item.TryGetCurrentPattern(ValuePattern.Pattern, out pattern) && !((ValuePattern)pattern).Current.IsReadOnly;
          if (role == ControlType.Edit || writable) {
            if (fields.Count >= 8) return null;
            var name = info.Name;
            var label = role == ControlType.Edit && info.IsEnabled && visible && name != null && name.Length <= 512 ? name : "";
            fields.Add(new KeyValuePair<string, Rect>(label, frame));
            if (writable && !string.IsNullOrWhiteSpace(label)) {
              var caption = LinkedCaption(info, (ValuePattern)pattern, label, runtime, viewport, until);
              if (caption != null) captions.Add(caption);
            }
            continue;
          }
          if (role == ControlType.Document ||
              role == ControlType.ComboBox || role == ControlType.List || role == ControlType.Tree ||
              role == ControlType.Table || role == ControlType.DataGrid ||
              role == ControlType.Button || role == ControlType.Hyperlink) continue;
          if (visible && role == ControlType.Text) {
            var value = item.GetCurrentPropertyValue(level, true);
            if (value != null && value.GetType().IsEnum) {
              var number = Convert.ToInt32(value);
              var name = info.Name;
              if (number == 1 || number == 2) {
                var parent = TreeWalker.ControlViewWalker.GetParent(item);
                if (parent != null && runtime.SequenceEqual(parent.GetRuntimeId())) {
                  if (string.IsNullOrWhiteSpace(name) || name.Length > 512) return null;
                  if (number == 1) titles.Add(name);
                  else names.Add(new KeyValuePair<string, Rect>(name, frame));
                }
              }
            }
          }
          queue.Enqueue(item);
        }
      }
      string recipient = null;
      if (names.Count == 1 && fields.Count == 1 && names[0].Value.Bottom <= fields[0].Value.Top) {
        var named = Regex.Match(fields[0].Key, @"^(?:write to|message|escreva para|mensagem para|escribe a|mensaje para) (.+)\z", RegexOptions.IgnoreCase);
        if (named.Success && SameHeading(named.Groups[1].Value, names[0].Key)) {
          var allHeadings = HeadingCount(page, level, until);
          if (allHeadings < 0) return null;
          var allFields = page.FindAll(TreeScope.Descendants, new OrCondition(
            new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Edit),
            new PropertyCondition(ValuePattern.IsReadOnlyProperty, false)));
          if (allHeadings == 1 && allFields.Count == 1) recipient = names[0].Key;
        }
      }
      if (Tools.Now() > until) return null;
      var current = HeadingPage(window);
      if (current == null || Tools.Now() > until || Front() != window || PidOf(window) != pid ||
          !runtime.SequenceEqual(current.GetRuntimeId()) || address != HeadingAddress(current) ||
          title != current.Current.Name) return null;
      var result = new Fields { { "origin", Origin(url) }, { "stepTab", PageTab(runtime, url) } };
      if (titles.Count == 1 && SameHeading(titles[0], title)) {
        result["title"] = title;
        if (recipient != null) result["recipient"] = recipient;
      }
      if (captions.Count != 0) result["captions"] = captions;
      if (result.Count == 2) return null;
      return result;
    } catch (Exception) { return null; }
  }

  static Fields LinkedCaption(AutomationElement.AutomationElementInformation field, ValuePattern value, string name, int[] page, Rect viewport, long until) {
    try {
      var id = field.AutomationId;
      if (string.IsNullOrWhiteSpace(id) || id.Length > 512) return null;
      var label = field.LabeledBy;
      if (label == null || value.Current.Value == name) return null;
      var info = label.Current;
      var frame = info.BoundingRectangle;
      if (info.ControlType != ControlType.Text || info.IsPassword || info.IsOffscreen ||
          frame.IsEmpty || !frame.IntersectsWith(viewport) || info.Name != name) return null;
      var parent = label;
      while (parent != null && Tools.Now() <= until) {
        parent = TreeWalker.ControlViewWalker.GetParent(parent);
        if (parent == null) return null;
        var runtime = parent.GetRuntimeId();
        if (runtime != null && page.SequenceEqual(runtime))
          return new Fields { { "id", id }, { "label", name } };
        var role = parent.Current.ControlType;
        if (role == ControlType.Edit || role == ControlType.Document) return null;
      }
    } catch (Exception) { return null; }
    return null;
  }

  static int HeadingCount(AutomationElement page, AutomationProperty level, long until) {
    var cache = new CacheRequest { TreeScope = TreeScope.Element };
    cache.Add(level);
    var count = 0;
    using (cache.Activate()) {
      var descendants = page.FindAll(TreeScope.Descendants, Condition.TrueCondition);
      if (descendants.Count > 250) return -1;
      foreach (AutomationElement item in descendants) {
        if (Tools.Now() > until) return -1;
        var value = item.GetCachedPropertyValue(level, true);
        if (value != null && value.GetType().IsEnum && Convert.ToInt32(value) == 2) count++;
      }
    }
    return count;
  }

  static bool SameHeading(string left, string right) {
    return string.Equals(left.Trim().Normalize(), right.Trim().Normalize(), StringComparison.OrdinalIgnoreCase);
  }

  static AutomationElement HeadingPage(IntPtr window) {
    var frame = Frame(window);
    if (frame == null) return null;
    var count = 0;
    AutomationElement page = null;
    bool late, takesExecution;
    var origins = Pages(window, out late, out takesExecution, (item, url) => { count++; page = item; });
    if (late || takesExecution || count != 1 || origins == null || origins.Length != 1) return null;
    var info = page.Current;
    var shown = Rect.Intersect(info.BoundingRectangle, frame.Value);
    return !info.IsOffscreen && !shown.IsEmpty &&
        shown.Width * shown.Height > frame.Value.Width * frame.Value.Height / 2 ? page : null;
  }

  static string HeadingAddress(AutomationElement item) {
    object value;
    return item != null && item.TryGetCurrentPattern(ValuePattern.Pattern, out value) ? ((ValuePattern)value).Current.Value : null;
  }

  static string Origin(Uri url) {
    if (url.OriginalString == "about:blank") return "about:blank";
    return url.Host == "" ? url.Scheme + ":" : url.Scheme + "://" + url.Host + (url.IsDefaultPort || url.Port < 0 ? "" : ":" + url.Port) + "/";
  }

  /** Percent escapes read once; a bad one keeps the path as written. */
  static string Decoded(string path) {
    if (Regex.IsMatch(path, "%(?![0-9A-Fa-f]{2})")) return path;
    try {
      return Regex.Replace(path, "(?:%[0-9A-Fa-f]{2})+", run => {
        var text = run.Value; // Value copies the whole run on each read.
        return new UTF8Encoding(false, true).GetString(
          Enumerable.Range(0, text.Length / 3).Select(at => Convert.ToByte(text.Substring(at * 3 + 1, 2), 16)).ToArray());
      });
    } catch (ArgumentException) { return path; }
  }

  /** The path with its "." and ".." steps resolved, as a browser does before reading it. */
  static string Resolved(string path) {
    var parts = new List<string>();
    foreach (var part in path.Split('/').Skip(1)) {
      var step = part.ToLowerInvariant().Replace("%2e", ".");
      if (step == "..") { if (parts.Count > 0) parts.RemoveAt(parts.Count - 1); }
      else if (step != ".") parts.Add(part);
    }
    return "/" + string.Join("/", parts);
  }

  /** This computer: localhost, ::1 or 127.0.0.0/8, also when mapped into IPv6. */
  static bool Loopback(Uri url, string host) {
    if (host == "localhost" || host.EndsWith(".localhost", StringComparison.Ordinal) ||
        Regex.IsMatch(host, @"^127(?:\.[0-9]{1,3}){3}$")) return true;
    System.Net.IPAddress address;
    // This runtime may spell ::1 out in full, so the address is compared, not its text.
    if (url.HostNameType != UriHostNameType.IPv6 || !System.Net.IPAddress.TryParse(url.DnsSafeHost, out address)) return false;
    var bytes = address.GetAddressBytes();
    return address.Equals(System.Net.IPAddress.IPv6Loopback) ||
      (bytes.Take(10).All(part => part == 0) && bytes[10] == 255 && bytes[11] == 255 && bytes[12] == 127);
  }

  /** Without one of these ends the rule cannot match, and a long path would restart it at every step. */
  static bool ExecutionPath(string path) {
    return (path.StartsWith("/terminals/", StringComparison.Ordinal) || path.EndsWith(".ipynb", StringComparison.Ordinal) ||
        path.EndsWith(".ipynb/", StringComparison.Ordinal)) &&
      Regex.IsMatch(path, @"^/(?:terminals/[0-9]+/?|(?:notebooks|lab/(?:workspaces/[\s\S]+?/)?tree)/[\s\S]+\.ipynb/?)\z");
  }

  internal static bool PageTakesExecution(Uri url) {
    if (url.Scheme != "http" && url.Scheme != "https") return false;
    var host = url.Host.ToLowerInvariant().TrimEnd('.');
    if (host == "colab.research.google.com") return true;
    if (!Loopback(url, host)) return false;
    // The path as the browser wrote it: this runtime rewrites escapes in AbsolutePath.
    var written = Regex.Match(url.OriginalString, @"^[^/]*//[^/?#]*([^?#]*)").Groups[1].Value;
    var read = Regex.Replace(Decoded(Resolved(written)), "/{2,}", "/").ToLowerInvariant();
    // As written or as read: reading a path another way never drops one already refused as written.
    return new[] { url.AbsolutePath, read }.Any(ExecutionPath);
  }
}

/** A UI Automation control in the words the app already uses. The list matches windows-ax.ts. */
static class Control {
  public static bool Fits(AutomationElement item, string role) {
    var kind = item.Current.ControlType;
    if (role == "AXTextField" || role == "AXTextArea") return kind == ControlType.Edit || kind == ControlType.Document;
    return Role(item) == role;
  }
  public static bool IsText(string role) { return role == "AXTextField" || role == "AXTextArea" || role == "AXComboBox"; }
  public static string Role(AutomationElement item) {
    if (item.Current.IsPassword) return "AXSecureTextField";
    var name = item.Current.ControlType.ProgrammaticName.Replace("ControlType.", "");
    switch (name) {
      case "Edit": return "AXTextField";
      case "Document": return item.Current.AutomationId == "RootWebArea" ? "AXWebArea" : "AXTextArea";
      case "Hyperlink": return "AXLink";
      case "Text": return "AXStaticText";
      case "Button":
        if (item.Current.AutomationId == "DropDown") {
          var parent = TreeWalker.RawViewWalker.GetParent(item);
          if (parent != null && parent.Current.ControlType == ControlType.ComboBox) return "AXMenuButton";
        }
        return "AXButton";
      case "ListItem": case "DataItem": case "TreeItem": return "AXRow";
      case "DataGrid": case "Table": return "AXTable";
      case "Tree": return "AXOutline";
      case "TabItem": return "AXTab";
      case "Tab": return "AXTabGroup";
      case "SplitButton": return "AXMenuButton";
      case "ToolBar": case "AppBar": return "AXToolbar";
      case "Spinner": return "AXIncrementor";
      case "Pane": case "Custom": return "AXGroup";
      default: return "AX" + name;
    }
  }
  public static Rect? Frame(AutomationElement item) {
    var place = item.Current.BoundingRectangle;
    return place.IsEmpty || place.Width <= 0 || place.Height <= 0 ? (Rect?)null : place;
  }
  /** The names the app read before, as hashes, have to be the ones on the control now. */
  public static bool Matches(AutomationElement item, Fields identity) {
    if (identity == null) return false;
    var id = Tools.Text(identity, "identifier");
    var label = Tools.Text(identity, "label");
    if (id == null && label == null) return false;
    if (Tools.Hash(item.Current.AutomationId) != id) return false;
    var shown = item.Current.Name;
    // `MEMORY` in windows-ax.ts takes the same reading out of the name of a browser tab.
    if (item.Current.ControlType == ControlType.TabItem && shown != null)
      shown = Regex.Replace(shown, @"\s[-–—]\s[^-–—]{1,60}[-–—:]\s*\d[\d.,\s]*\p{L}{1,3}$", "");
    var name = Tools.Hash(shown);
    return label == name || (name == null && id != null);
  }
  public static T As<T>(AutomationElement item, AutomationPattern kind) where T : class {
    object pattern;
    return item.TryGetCurrentPattern(kind, out pattern) ? pattern as T : null;
  }
  public static string Value(AutomationElement item) {
    if (item.Current.IsPassword) return null;
    try {
      var value = As<ValuePattern>(item, ValuePattern.Pattern);
      if (value != null) return value.Current.Value ?? "";
      var text = As<TextPattern>(item, TextPattern.Pattern);
      return text == null ? null : text.DocumentRange.GetText(200000);
    } catch (Exception) { return null; }
  }
  public static AutomationElement At(Rect place, string role) {
    var center = new System.Windows.Point(place.X + place.Width / 2, place.Y + place.Height / 2);
    for (var attempt = 0; attempt < 4; attempt++) {
      if (attempt > 0) Thread.Sleep(15);
      try {
        var item = AutomationElement.FromPoint(center);
        for (var up = 0; up < 8 && item != null; up++) {
          var frame = Frame(item);
          if (frame != null && Tools.Near(frame.Value, place) && Fits(item, role)) return item;
          item = TreeWalker.ControlViewWalker.GetParent(item);
        }
      } catch (Exception) { }
    }
    return null;
  }
  /** The only control with this role in this place of the window, which may be behind others. */
  public static AutomationElement Inside(IntPtr window, Rect place, string role, long deadline) {
    AutomationElement found = null;
    var queue = new Queue<AutomationElement>();
    queue.Enqueue(AutomationElement.FromHandle(window));
    while (queue.Count > 0) {
      if (Tools.NowNs() > deadline) return null;
      foreach (AutomationElement item in queue.Dequeue().FindAll(TreeScope.Children, Condition.TrueCondition)) {
        var frame = Frame(item);
        if (frame != null && Tools.Near(frame.Value, place) && Fits(item, role)) {
          if (found != null) return null;
          found = item;
        }
        queue.Enqueue(item);
      }
    }
    return found;
  }
}

/** What Skyberga itself sends. The tag travels with each event, and the guard knows it by that. */
static class Send {
  public static readonly IntPtr Release = new IntPtr(0x4d584552);
  static Native.Input Key(ushort key, ushort scan, uint flags, IntPtr tag) {
    return new Native.Input { Kind = 1, Body = new Native.InputBody { Key = new Native.KeyInput { Key = key, Scan = scan, Flags = flags, Extra = tag } } };
  }
  static bool Post(List<Native.Input> inputs) {
    return Native.SendInput((uint)inputs.Count, inputs.ToArray(), Marshal.SizeOf(typeof(Native.Input))) == inputs.Count;
  }
  static uint Extended(ushort key) { return (key >= 0x21 && key <= 0x28) || key == 0x2e ? 1u : 0u; }
  public static bool Combo(IList<ushort> held, ushort key, IntPtr tag) {
    var inputs = held.Select(one => Key(one, 0, 0, tag)).ToList();
    inputs.Add(Key(key, 0, Extended(key), tag));
    inputs.Add(Key(key, 0, Extended(key) | 2, tag));
    inputs.AddRange(held.Reverse().Select(one => Key(one, 0, 2, tag)));
    return Post(inputs);
  }
  /** A key that no app knows. */
  public static void Nudge() { Post(new List<Native.Input> { Key(0xe8, 0, 0, Release), Key(0xe8, 0, 2, Release) }); }
  /** A line break is Shift+Enter, so it never sends a form or a message. */
  public static bool Text(string part, IntPtr tag) {
    if (part == "\n") return Combo(new ushort[] { 0x10 }, 0x0d, tag);
    var inputs = new List<Native.Input>();
    foreach (var unit in part) { inputs.Add(Key(0, unit, 4, tag)); inputs.Add(Key(0, unit, 6, tag)); }
    return Post(inputs);
  }
  public static bool Mouse(Native.Point at, uint flags, int data, IntPtr tag) {
    double left = Native.GetSystemMetrics(76), top = Native.GetSystemMetrics(77);
    double width = Native.GetSystemMetrics(78), height = Native.GetSystemMetrics(79);
    var input = new Native.MouseInput {
      X = (int)Math.Round((at.X - left) * 65535 / (width - 1)), Y = (int)Math.Round((at.Y - top) * 65535 / (height - 1)),
      Flags = flags | 1 | 0x8000 | 0x4000, Data = unchecked((uint)data), Extra = tag,
    };
    return Post(new List<Native.Input> { new Native.Input { Kind = 0, Body = new Native.InputBody { Mouse = input } } });
  }
  /** Lets go of what a cut step left down, except what the person is holding. */
  public static bool Clean(ICollection<uint> person) {
    var inputs = new List<Native.Input>();
    foreach (ushort key in new ushort[] { 0xa0, 0xa1, 0xa2, 0xa3, 0xa4, 0xa5 })
      if (Native.GetAsyncKeyState(key) < 0 && !person.Contains(key)) inputs.Add(Key(key, 0, 2, Release));
    foreach (var button in new[] { new uint[] { 1, 4 }, new uint[] { 2, 0x10 } })
      if (Native.GetAsyncKeyState((int)button[0]) < 0 && !person.Contains(button[0]))
        inputs.Add(new Native.Input { Kind = 0, Body = new Native.InputBody { Mouse = new Native.MouseInput { Flags = button[1], Extra = Release } } });
    return inputs.Count == 0 || Post(inputs);
  }
}

sealed class Guard {
  sealed class Seen { public bool Keyboard, Injected, Move; public uint Key; public bool Down; public IntPtr Extra; public Native.Point At; public bool Alt; }
  sealed class Armed { public string Session; public int Generation; public Program Process; public long Tag; public long Window; public int Pid; }

  readonly BlockingCollection<Action> work = new BlockingCollection<Action>();
  readonly HashSet<uint> person = new HashSet<uint>();
  readonly HashSet<uint> retired = new HashSet<uint>();
  readonly List<int> waiting = new List<int>();
  Native.Hook keys, mouse;
  volatile bool hooked;
  string session = "skyberga-inactive", phase = "idle", lastHealth;
  int generation;
  bool secure, hadHuman, personStarted, pressing, cleanupFailed, shutdown;
  long humanUntil, lastHeartbeat = Tools.Now(), lastEscape = -10000, sharedUntil, nextDesk;
  long safeUntil = long.MaxValue;
  bool escapeDown;
  long hud;
  sealed class Pick {
    public long Hud, Until;
    public Native.Point From;
    public IntPtr Window;
    public bool Done;
  }
  volatile Pick pick;
  Pick pressed;
  Armed armed, shared;
  Program stopping;

  void Event(string type, string source, string reason = null) {
    pick = null;
    StopExecutor();
    var message = new Fields {
      { "kind", "event" },
      { "event", new Fields {
        { "sessionId", session }, { "generation", generation }, { "type", type }, { "source", source },
        { "timestamp", (long)(DateTime.UtcNow - new DateTime(1970, 1, 1)).TotalMilliseconds } } },
    };
    if (reason != null) message["reason"] = reason;
    Tools.Print(message);
  }
  void Ack(int id, bool ok) { if (id > 0) Tools.Print(new Fields { { "kind", "ack" }, { "id", id }, { "ok", ok } }); }
  void Health() {
    var human = Tools.Now() < humanUntil;
    var next = hooked + "|" + secure + "|" + human;
    if (next == lastHealth) return;
    lastHealth = next;
    Tools.Print(new Fields { { "kind", "health" }, { "tapActive", hooked }, { "secureInput", secure }, { "human", human } });
  }
  void StopExecutor() {
    if (armed == null) return;
    stopping = armed.Process;
    armed = null;
    stopping.Stop();
  }
  /** The lock screen and the permission screen of Windows are another desktop, where nothing is seen. */
  public static bool Away() {
    var desk = Native.OpenInputDesktop(0, false, 1);
    if (desk == IntPtr.Zero) return true;
    var name = new StringBuilder(64);
    int needed;
    var known = Native.GetUserObjectInformation(desk, 2, name, name.Capacity * 2, out needed);
    Native.CloseDesktop(desk);
    return !known || name.ToString() != "Default";
  }
  void WatchFocus() {
    while (true) {
      var start = Tools.Now();
      bool safe = false;
      try {
        var item = AutomationElement.FocusedElement;
        safe = item == null ? Windows.Front() == IntPtr.Zero : !item.Current.IsPassword;
      } catch (Exception) {}
      Interlocked.Exchange(ref safeUntil, safe ? start + 750 : 0);
      Thread.Sleep(100);
    }
  }
  void Tick() {
    var now = Tools.Now();
    if (pick != null && (now - lastHeartbeat > 750 || now >= pick.Until)) FinishPick(pick, null);
    if (now >= nextDesk) {
      nextDesk = now + 100;
      var away = Away() || now >= Interlocked.Read(ref safeUntil);
      if (away != secure) {
        secure = away;
        Health();
        if (secure) Event("secureInput", "secureInput");
      }
    }
    if (armed != null && (now - lastHeartbeat > 750 || !armed.Process.Alive)) {
      hooked = false;
      Event("tapLost", "watchdog");
    }
    if (stopping != null && !stopping.Alive) {
      stopping.Dispose();
      stopping = null;
      cleanupFailed = !Send.Clean(person);
      foreach (var id in waiting) Ack(id, !cleanupFailed);
      waiting.Clear();
    }
    Health();
    if (shutdown && stopping == null) Environment.Exit(cleanupFailed ? 1 : 0);
  }
  static bool Modifier(uint key) { return (key >= 0x10 && key <= 0x12) || (key >= 0xa0 && key <= 0xa5) || key == 0x5b || key == 0x5c; }

  void Input(Seen seen) {
    // 0xb9 is no key: UI Automation itself sends it before it focuses a control.
    if (seen.Extra == Send.Release || (seen.Injected && seen.Key == 0xb9)) return;
    var physical = !seen.Injected;
    if (physical && !seen.Move && seen.Key != 0) { if (seen.Down) person.Add(seen.Key); else person.Remove(seen.Key); }
    if (secure || !hooked || shutdown) return;
    // Windows keeps only half of the tag of a mouse event.
    var tag = (uint)seen.Extra.ToInt64();
    if (armed != null && seen.Injected && tag == (uint)armed.Tag) return;
    var now = Tools.Now();
    if (shared != null) {
      if (now >= sharedUntil) { shared = null; retired.Clear(); }
      else if (seen.Injected && retired.Contains(tag)) return;
    }
    // Also from a screen keyboard or a remote session: to stop is always allowed.
    if (seen.Keyboard && seen.Key == 0x1b) {
      var repeated = seen.Down && escapeDown;
      escapeDown = seen.Down;
      if (seen.Down && !repeated) {
        if (now - lastEscape <= 400) { lastEscape = -10000; Event("escape", "eventTap"); return; }
        lastEscape = now;
      }
      if (phase == "pointing") return;
    }
    var onHud = !seen.Keyboard && !seen.Move && HudAt(seen.At);
    if (!seen.Keyboard && seen.Key == 1) {
      var counts = physical && phase == "awaiting_approval" && onHud;
      if (!seen.Down && pressing && counts)
        Tools.Print(new Fields { { "kind", "press" }, { "sessionId", session }, { "generation", generation } });
      pressing = seen.Down && counts;
    }
    if (physical && (seen.Keyboard ? hud != 0 && Native.GetForegroundWindow().ToInt64() == hud : onHud)) return;
    if (physical && seen.Move && (phase == "pointing" || phase == "confirming_crop" || phase == "awaiting_approval")) return;
    if (physical && personStarted) {
      var press = seen.Down && !seen.Move && !Modifier(seen.Key) && !(seen.Key == 9 && seen.Alt);
      var target = armed ?? shared;
      if (press && target != null && target.Window != 0 && Receives(target, seen)) {
        if (armed != null) retired.Add((uint)armed.Tag);
        shared = target;
        sharedUntil = now + 1000;
        Event("takeover", "eventTap", seen.Keyboard ? "keyboard" : "mouse");
      }
      return;
    }
    humanUntil = now + 160;
    if (armed == null && (phase == "idle" || phase == "paused_human" || phase == "stopped" || phase == "error")) { Health(); return; }
    if (hadHuman) return;
    hadHuman = true;
    Health();
    Event("takeover", "eventTap", physical ? (seen.Keyboard ? "keyboard" : "mouse") : null);
  }
  static bool Receives(Armed target, Seen seen) {
    var window = seen.Keyboard ? Native.GetForegroundWindow() : Windows.At(seen.At.X, seen.At.Y);
    return window.ToInt64() == target.Window;
  }
  bool HudAt(Native.Point at) { return hud != 0 && Windows.At(at.X, at.Y).ToInt64() == hud && Windows.PidOf(new IntPtr(hud)) == Tools.Owner; }

  void Command(Fields value) {
    var id = Tools.Get(value, "id", 0);
    var here = Tools.Text(value, "sessionId") == session && Tools.Get(value, "generation", -1) == generation;
    switch (Tools.Text(value, "op")) {
      case "heartbeat": lastHeartbeat = Tools.Now(); break;
      case "scope":
        var next = Tools.Text(value, "sessionId");
        var at = Tools.Get(value, "generation", -1);
        if (next == null || at < generation) return;
        if (!here) { StopExecutor(); hadHuman = false; session = next; generation = at; }
        phase = Tools.Get(value, "phase", "idle");
        if (!here || phase != "pointing") pick = null;
        personStarted = Tools.Get(value, "personStarted", false);
        break;
      case "arm": Ack(id, here && Arm(value)); break;
      case "disarm":
        var mine = here && armed != null && armed.Tag == Tools.Get(value, "eventTag", 0L) && armed.Process.Pid == Tools.Get(value, "pid", 0) && armed.Process.Alive;
        if (mine) { armed.Process.Dispose(); armed = null; }
        Ack(id, mine);
        break;
      case "revoke":
        StopExecutor();
        if (stopping == null) Ack(id, !cleanupFailed); else waiting.Add(id);
        break;
      case "recover":
        if (!hooked) { hooked = keysOn; lastHealth = null; }
        if (cleanupFailed && stopping == null) cleanupFailed = !Send.Clean(person);
        Health();
        if (!hooked || secure || cleanupFailed) Ack(id, false);
        else if (stopping != null) waiting.Add(id);
        else Ack(id, true);
        break;
      case "hud":
        hud = Tools.Get(Tools.Get<Fields>(value, "hud", null), "windowId", 0L);
        if (pick != null && hud != pick.Hud) FinishPick(pick, null);
        break;
      case "hudAt":
        Ack(id, here && hooked && !secure && HudAt(new Native.Point { X = (int)Tools.Get(value, "x", -1e6), Y = (int)Tools.Get(value, "y", -1e6) }));
        break;
      case "aim":
        if (!here || phase != "pointing" || !hooked || secure || hud == 0 || armed != null || pick != null) {
          Ack(id, false);
          break;
        }
        pick = new Pick { Hud = hud, Until = Tools.Now() + 30000 };
        Ack(id, true);
        break;
      case "chord": break;
      default: Close(); break;
    }
  }
  bool Arm(Fields value) {
    var tag = Tools.Get(value, "eventTag", 0L);
    var paste = Tools.Get(value, "protectedPaste", false);
    if (tag <= 0 || !(phase == "acting" || phase == "observing" || ((phase == "idle" || phase == "error") && paste)) ||
        !hooked || secure || cleanupFailed || Tools.Now() < humanUntil || stopping != null || hadHuman) return false;
    var process = Program.Find(Tools.Get(value, "pid", 0), true);
    if (process == null) return false;
    if (process.Parent != Tools.Owner || (armed != null && armed.Process.Started != process.Started)) { process.Dispose(); return false; }
    armed = new Armed { Session = session, Generation = generation, Process = process, Tag = tag,
      Window = Tools.Get(value, "targetWindow", 0L), Pid = Tools.Get(value, "targetPid", 0) };
    lastHeartbeat = Tools.Now();
    return true;
  }
  void Close() { if (shutdown) return; shutdown = true; StopExecutor(); }

  volatile bool keysOn;
  void FinishPick(Pick attempt, Native.Point? to) {
    if (attempt != pick) return;
    pick = null;
    if (phase != "pointing" || !hooked || secure || shutdown) return;
    var now = Tools.Now();
    if (now >= attempt.Until || now - lastHeartbeat > 750) to = null;
    var message = new Fields { { "kind", "gesture" }, { "sessionId", session }, { "generation", generation }, { "gesture", "cancel" } };
    var surface = to != null && attempt.Window != IntPtr.Zero &&
      Windows.At(to.Value.X, to.Value.Y) == attempt.Window
      ? Windows.Surface(0, attempt.Window.ToInt64(), null) : null;
    if (surface != null && Tools.Get(surface, "focused", false) && Tools.Get(surface, "appPid", 0) != Tools.Owner) {
      var from = attempt.From;
      int width = Math.Abs(to.Value.X - from.X), height = Math.Abs(to.Value.Y - from.Y);
      message["gesture"] = "pick";
      message["picked"] = surface["identity"];
      // A long and thin area is a line of text or a column: it grows to the least a crop can have.
      if (width >= 16 || height >= 16) {
        int wide = Math.Max(16, width), tall = Math.Max(16, height);
        message["region"] = new Fields { { "x", Math.Min(from.X, to.Value.X) - (wide - width) / 2 }, { "y", Math.Min(from.Y, to.Value.Y) - (tall - height) / 2 }, { "width", wide }, { "height", tall } };
      }
      else message["at"] = new Fields { { "x", from.X }, { "y", from.Y } };
    }
    Tools.Print(message);
  }

  bool Select(Seen seen) {
    var attempt = pick;
    if (seen.Keyboard) {
      if (attempt == null || attempt.Done || seen.Key != 0x1b || !seen.Down) return false;
      attempt.Done = true;
      work.Add(() => FinishPick(attempt, null));
      return true;
    }
    if (seen.Injected || seen.Key != 1) return false;
    if (!seen.Down) {
      var down = pressed;
      if (down == null) return false;
      pressed = null;
      if (down.Done) return true;
      down.Done = true;
      work.Add(() => FinishPick(down, seen.At));
      return true;
    }
    if (attempt == null || attempt.Done || Tools.Now() >= attempt.Until) return false;
    var window = Windows.At(seen.At.X, seen.At.Y);
    if (window.ToInt64() == attempt.Hud) return false;
    attempt.From = seen.At;
    attempt.Window = window;
    pressed = attempt;
    return true;
  }

  void Listen(ManualResetEvent ready) {
    keys = (code, kind, data) => {
      if (code >= 0) {
        var one = (Native.KeyHook)Marshal.PtrToStructure(data, typeof(Native.KeyHook));
        var seen = new Seen { Keyboard = true, Key = one.Key, Down = (one.Flags & 0x80) == 0, Injected = (one.Flags & 0x10) != 0, Alt = (one.Flags & 0x20) != 0, Extra = one.Extra };
        var cancel = Select(seen);
        work.Add(() => Input(seen));
        if (cancel) return new IntPtr(1);
      }
      return Native.CallNextHookEx(IntPtr.Zero, code, kind, data);
    };
    mouse = (code, kind, data) => {
      if (code >= 0) {
        var one = (Native.MouseHook)Marshal.PtrToStructure(data, typeof(Native.MouseHook));
        var what = kind.ToInt32();
        var button = what == 0x201 || what == 0x202 ? 1u : what == 0x204 || what == 0x205 ? 2u : what == 0x207 || what == 0x208 ? 4u : 0u;
        var seen = new Seen { Key = button, Down = what == 0x201 || what == 0x204 || what == 0x207, Move = what == 0x200, Injected = (one.Flags & 1) != 0, Extra = one.Extra, At = one.At };
        if (Select(seen)) return new IntPtr(1);
        work.Add(() => Input(seen));
      }
      return Native.CallNextHookEx(IntPtr.Zero, code, kind, data);
    };
    var module = Native.GetModuleHandle(null);
    keysOn = Native.SetWindowsHookEx(13, keys, module, 0) != IntPtr.Zero && Native.SetWindowsHookEx(14, mouse, module, 0) != IntPtr.Zero;
    hooked = keysOn;
    ready.Set();
    Native.Message message;
    while (Native.GetMessage(out message, IntPtr.Zero, 0, 0) > 0) { }
  }
  void Read() {
    string line;
    while ((line = Console.In.ReadLine()) != null) {
      Fields message = null;
      try { if (line.Length <= 8192) message = Tools.Json.Deserialize<Fields>(line); } catch (Exception) { }
      var next = message;
      work.Add(() => { if (next == null) Close(); else if (!shutdown) Command(next); });
    }
    work.Add(Close);
  }
  public void Run() {
    using (var ready = new ManualResetEvent(false)) {
      new Thread(() => Listen(ready)) { IsBackground = true, Priority = ThreadPriority.Highest }.Start();
      ready.WaitOne();
    }
    new Thread(Read) { IsBackground = true }.Start();
    secure = Away();
    if (Environment.GetEnvironmentVariable("MEXERICA_SKYBERGA_WINDOWS_LIVE") == "1") {
      safeUntil = 0;
      secure = true;
      new Thread(WatchFocus) { IsBackground = true }.Start();
    }
    Health();
    while (true) {
      Action next;
      if (work.TryTake(out next, 10)) next();
      Tick();
    }
  }
}

sealed class Executor {
  readonly Fields request;
  readonly long deadline, began = Tools.Now();
  readonly int pid;
  readonly IntPtr window, tag;
  readonly string mode, action, role;
  readonly Rect place;

  static readonly Fields Refused = new Fields { { "verified", false } };
  static Fields Told(string via, string seen, bool verified = false) {
    return new Fields { { "verified", verified }, { "via", via }, { "observedSummary", seen } };
  }

  public Executor(Fields request) {
    this.request = request;
    long.TryParse(Tools.Text(request, "deadlineNs"), out deadline);
    pid = Tools.Get(request, "pid", 0);
    window = new IntPtr(Tools.Get(request, "windowId", 0L));
    tag = new IntPtr(Tools.Get(request, "eventTag", 0L));
    mode = Tools.Text(request, "mode");
    action = Tools.Text(request, "action");
    role = Tools.Text(request, "role");
    place = Tools.Bounds(Tools.Get<Fields>(request, "bounds", null)) ?? Rect.Empty;
  }

  bool Allowed() {
    if (pid <= 1 || pid == Tools.Owner || Windows.PidOf(window) != pid || Tools.NowNs() >= deadline) return false;
    using (var app = Program.Find(pid)) return app != null && app.StartTime == Tools.Text(request, "startTime");
  }
  /** The app waits 1500 ms for the answer, so a long text stops before that and says so. */
  bool InTime(int ms) { return Tools.Now() - began < ms; }
  bool InFront() { return Native.GetForegroundWindow() == window; }
  /** The bar may hold the keyboard. The app under it takes it back only when it is the one admitted. */
  bool Front() {
    return InFront() || (Windows.Front() == window && Windows.Raise(window));
  }

  public Fields Run() {
    if ((mode != "act" && mode != "background") || tag == IntPtr.Zero || place.IsEmpty || !Allowed()) return Refused;
    if (action == "keys" || action == "live_keys" || action == "window_scroll" || action == "menu") return OnWindow();
    var front = Native.GetForegroundWindow();
    var result = OnControl();
    // Some apps come forward when a control of theirs is used. The person keeps the window they were in.
    if (mode == "background" && front != window && front != IntPtr.Zero && InFront()) Windows.Raise(front);
    return result;
  }

  Fields OnWindow() {
    var frame = Windows.Frame(window);
    if (frame == null || !Tools.Near(frame.Value, place) || !Front()) return Refused;
    var focused = Focused();
    if (focused != null && focused.Current.IsPassword) return Refused;
    if (!DraftFits() || !Allowed() || !InFront()) return Refused;
    if (action == "menu") return Menu();
    if (action == "window_scroll") return Wheel(place) ? Told(mode == "act" ? "hid-events" : "pid-events", "unconfirmed") : Refused;
    var held = new List<ushort>();
    ushort key;
    if (!Keys.Read(Tools.Text(request, "keys"), held, out key) || !Send.Combo(held, key, tag)) return Refused;
    Thread.Sleep(80);
    return Told("pid-events", "unconfirmed");
  }

  AutomationElement Focused() {
    try {
      var item = AutomationElement.FocusedElement;
      return item != null && item.Current.ProcessId == pid ? item : null;
    } catch (Exception) { return null; }
  }
  bool DraftFits() {
    var draft = Tools.Get<Fields>(request, "draft", null);
    return draft == null || Draft.Matches(window, draft, action == "live_keys" ? Focused() : null, action == "live_keys");
  }

  bool Wheel(Rect over) {
    var amount = Tools.Get(request, "amount", 0);
    var way = Tools.Text(request, "direction");
    if (amount < 1 || amount > 10 || (way != "up" && way != "down")) return false;
    var at = Center(over);
    var turn = (way == "up" ? 120 : -120) * amount;
    if (mode == "act") return Reaches(at) && Send.Mouse(at, 0, 0, tag) && Send.Mouse(at, 0x800, turn, tag);
    return Native.PostMessage(window, 0x20a, new IntPtr((long)turn << 16), new IntPtr((at.Y << 16) | (at.X & 0xffff)));
  }
  static Native.Point Center(Rect of) { return new Native.Point { X = (int)(of.X + of.Width / 2), Y = (int)(of.Y + of.Height / 2) }; }
  bool Reaches(Native.Point at) { return Windows.At(at.X, at.Y) == window; }

  static string MenuName(string text) {
    var name = text.Split('\t')[0].Replace("&", "").Replace("…", "").Replace("...", "").Trim().Normalize(NormalizationForm.FormD);
    return new string(name.Where(c => CharUnicodeInfo.GetUnicodeCategory(c) != UnicodeCategory.NonSpacingMark).ToArray()).ToLowerInvariant();
  }
  Fields Menu() {
    var names = (Tools.Text(request, "menu") ?? "").Split('>').Select(MenuName).ToArray();
    if (names.Length < 2 || names.Contains("")) return Refused;
    var classic = Native.GetMenu(window);
    return classic == IntPtr.Zero ? DrawnMenu(names) : ClassicMenu(classic, names);
  }
  /** A menu of Windows itself is read and chosen without opening it on the screen. */
  Fields ClassicMenu(IntPtr menu, string[] names) {
    const uint ByPosition = 0x400, Disabled = 3;
    for (var level = 0; level < names.Length; level++) {
      var found = -1;
      for (var at = 0; at < Native.GetMenuItemCount(menu); at++) {
        var text = new StringBuilder(512);
        Native.GetMenuString(menu, (uint)at, text, text.Capacity, ByPosition);
        if (MenuName(text.ToString()) != names[level]) continue;
        if (found >= 0) return Refused;
        found = at;
      }
      if (found < 0 || (Native.GetMenuState(menu, (uint)found, ByPosition) & Disabled) != 0) return Refused;
      var inside = Native.GetSubMenu(menu, found);
      if (level < names.Length - 1) {
        if (inside == IntPtr.Zero) return Refused;
        // The app fills in the menu, and what is allowed in it, when it is about to open.
        IntPtr done;
        Native.SendMessageTimeout(window, 0x117, inside, new IntPtr(found), 2, 200, out done);
        menu = inside;
        continue;
      }
      var id = Native.GetMenuItemID(menu, found);
      if (inside != IntPtr.Zero || id == 0 || id == uint.MaxValue || !Allowed() || !InFront() ||
          !Native.PostMessage(window, 0x111, new IntPtr(id), IntPtr.Zero)) return Refused;
    }
    return Told("ax-press", "unconfirmed");
  }
  /** The windows a drawn menu opens in, besides the one of the app. */
  IEnumerable<AutomationElement> Popups() {
    for (var next = Native.GetTopWindow(IntPtr.Zero); next != IntPtr.Zero; next = Native.GetWindow(next, 2))
      if (next != window && Windows.PidOf(next) == pid && Native.IsWindowVisible(next)) yield return AutomationElement.FromHandle(next);
  }
  Fields DrawnMenu(string[] names) {
    var items = new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.MenuItem);
    var opened = false;
    var from = AutomationElement.FromHandle(window);
    for (var level = 0; level < names.Length; level++) {
      AutomationElement[] found = null;
      for (var wait = 0; wait < 8; wait++) {
        var places = opened ? new[] { from }.Concat(Popups()) : new[] { from };
        found = places.SelectMany(one => one.FindAll(TreeScope.Descendants, items).Cast<AutomationElement>())
          .Where(one => MenuName(one.Current.Name) == names[level] && one.Current.IsEnabled)
          .GroupBy(one => string.Join(".", one.GetRuntimeId())).Select(one => one.First()).ToArray();
        if (found.Length > 0 || !opened || Tools.NowNs() > deadline + 700000000L) break;
        Thread.Sleep(25);
      }
      var last = level == names.Length - 1;
      var expand = found.Length == 1 ? Control.As<ExpandCollapsePattern>(found[0], ExpandCollapsePattern.Pattern) : null;
      var invoke = found.Length == 1 ? Control.As<InvokePattern>(found[0], InvokePattern.Pattern) : null;
      if ((last ? (object)invoke : expand) == null || Windows.PidOf(window) != pid) {
        if (!opened) return Refused;
        Send.Combo(new ushort[0], 0x1b, tag);
        return Told("ax-press", "unconfirmed");
      }
      if (!opened && !Allowed()) return Refused;
      Do(last ? (Action)invoke.Invoke : expand.Expand);
      opened = true;
      from = found[0];
    }
    return Told("ax-press", "unconfirmed");
  }
  /** An app may not answer until the dialog it opened closes, so the wait is short. */
  static void Do(Action what) {
    var thread = new Thread(() => { try { what(); } catch (Exception) { } }) { IsBackground = true };
    thread.SetApartmentState(ApartmentState.MTA);
    thread.Start();
    thread.Join(300);
  }

  sealed class State {
    public string Value, Toggle; public bool? Selected; public bool Focus; public Rect? Window;
    public State(AutomationElement item, IntPtr window) {
      Window = Windows.Frame(window);
      try {
        Value = Control.Value(item);
        var toggle = Control.As<TogglePattern>(item, TogglePattern.Pattern);
        if (toggle != null) Toggle = toggle.Current.ToggleState.ToString();
        var select = Control.As<SelectionItemPattern>(item, SelectionItemPattern.Pattern);
        if (select != null) Selected = select.Current.IsSelected;
        var expand = Control.As<ExpandCollapsePattern>(item, ExpandCollapsePattern.Pattern);
        if (expand != null) Toggle += expand.Current.ExpandCollapseState;
        Focus = item.Current.HasKeyboardFocus;
      } catch (Exception) { }
    }
    public string Effect(State next) {
      if ((Value != null && next.Value != null && Value != next.Value) || (Toggle != null && next.Toggle != null && Toggle != next.Toggle)) return "state_changed";
      if (Window != null && next.Window != null && Window != next.Window) return "window_changed";
      if (Selected != null && next.Selected != null && Selected != next.Selected) return "selection_changed";
      return !Focus && next.Focus ? "focus_changed" : null;
    }
  }

  AutomationElement Find() {
    if (action == "paste") return Focused();
    return mode == "background" ? Control.Inside(window, place, role, deadline) : Control.At(place, role);
  }
  bool Fits(AutomationElement item) {
    try {
      var frame = Control.Frame(item);
      return item.Current.ProcessId == pid && !item.Current.IsPassword && frame != null && (action == "paste" ||
        (Tools.Near(frame.Value, place) && Control.Fits(item, role) && Control.Matches(item, Tools.Get<Fields>(request, "controlIdentity", null))));
    } catch (Exception) { return false; }
  }
  bool May(AutomationElement item) { return Fits(item) && DraftFits() && Allowed(); }

  Fields OnControl() {
    var frame = Windows.Frame(window);
    if (frame == null || !frame.Value.Contains(place) || (mode == "act" && !Front())) return Refused;
    var item = Find();
    if (item == null || !Fits(item)) {
      if (action == "click" && role == "AXRow" && mode == "act" &&
          Tools.Get(request, "button", "left") == "left" && Tools.Get<Fields>(request, "drop", null) == null)
        return ChooseVisiblePageOption();
      return Refused;
    }
    if (action == "type_text" || action == "paste") return Type(item);
    if (action == "scroll") {
      if (mode == "act" && role == "AXList" && IsEdgePageList(item)) return ScrollPageList(item);
      var before = new State(item, window);
      if (!May(item) || !Wheel(place)) return Refused;
      return Watch(item, before, mode == "act" ? "hid-events" : "pid-events");
    }
    return action == "click" ? Click(item) : Refused;
  }

  bool IsEdgePageList(AutomationElement item) {
    if (item.Current.ControlType != ControlType.List) return false;
    using (var app = Program.Find(pid))
      if (app == null || Windows.FileOf(app.Path) != "msedge") return false;
    var selection = Control.As<SelectionPattern>(item, SelectionPattern.Pattern);
    if (selection == null || selection.Current.CanSelectMultiple) return false;
    var walk = TreeWalker.RawViewWalker;
    var parent = walk.GetParent(item);
    for (var depth = 0; depth < 24 && parent != null; depth++, parent = walk.GetParent(parent)) {
      var current = parent.Current;
      if (current.ProcessId != pid || current.IsPassword || current.ControlType == ControlType.ComboBox)
        return false;
      if (current.ControlType == ControlType.Document) return true;
    }
    return false;
  }

  Fields ScrollPageList(AutomationElement item) {
    var scroll = Control.As<ScrollPattern>(item, ScrollPattern.Pattern);
    var direction = Tools.Text(request, "direction");
    var amount = Tools.Get(request, "amount", 0);
    if (scroll == null || !scroll.Current.VerticallyScrollable || amount < 1 || amount > 10 ||
        (direction != "up" && direction != "down") || !InFront() || !May(item)) return Refused;
    var before = scroll.Current.VerticalScrollPercent;
    var move = direction == "down" ? ScrollAmount.SmallIncrement : ScrollAmount.SmallDecrement;
    for (var i = 0; i < amount && InFront() && May(item); i++) {
      var at = scroll.Current.VerticalScrollPercent;
      if ((direction == "down" && at >= 100) || (direction == "up" && at <= 0)) break;
      scroll.Scroll(ScrollAmount.NoAmount, move);
    }
    if (InFront() && Fits(item) && scroll.Current.VerticalScrollPercent != before)
      return Told("ax-press", "state_changed", true);
    return Told("ax-press", "unconfirmed");
  }

  Fields ChooseVisiblePageOption() {
    if (!InFront() || !Allowed()) return Refused;
    using (var app = Program.Find(pid))
      if (app == null || Windows.FileOf(app.Path) != "msedge") return Refused;
    var item = Control.Inside(window, place, role, deadline);
    if (item == null || !Fits(item)) return Refused;
    var selection = Control.As<SelectionItemPattern>(item, SelectionItemPattern.Pattern);
    var field = selection == null ? null : PageChoice(item, selection);
    return field == null ? Refused : ChoosePageOption(item, field, selection);
  }
  Fields Watch(AutomationElement item, State before, string via) {
    for (var i = 0; i < 6; i++) {
      Thread.Sleep(40);
      var effect = before.Effect(new State(item, window));
      if (effect != null) return Told(via, effect, true);
    }
    return Told(via, "no_change");
  }
  Fields Click(AutomationElement item) {
    var before = new State(item, window);
    var button = Tools.Get(request, "button", "left");
    var drop = Tools.Bounds(Tools.Get<Fields>(request, "drop", null));
    if (button == "left" && drop == null) {
      Action press = null;
      var via = "ax-press";
      if (Control.IsText(role) && role != "AXComboBox") { press = item.SetFocus; via = "ax-focus"; }
      else {
        var invoke = Control.As<InvokePattern>(item, InvokePattern.Pattern);
        var toggle = Control.As<TogglePattern>(item, TogglePattern.Pattern);
        var select = Control.As<SelectionItemPattern>(item, SelectionItemPattern.Pattern);
        var expand = Control.As<ExpandCollapsePattern>(item, ExpandCollapsePattern.Pattern);
        var choice = role == "AXRow" && select != null
          ? PageChoice(item, select) : null;
        if (choice != null) return ChoosePageOption(item, choice, select);
        if (select != null && role == "AXRow") press = select.Select;
        else if (invoke != null) press = invoke.Invoke;
        else if (toggle != null) press = toggle.Toggle;
        else if (select != null) press = select.Select;
        else if (expand != null) press = () => { if (expand.Current.ExpandCollapseState == ExpandCollapseState.Expanded) expand.Collapse(); else expand.Expand(); };
      }
      if (press != null) {
        if (!May(item)) return Refused;
        Do(press);
        return Watch(item, before, via);
      }
    }
    // Only the real pointer is left, and it needs the window in front.
    if (mode != "act") return Refused;
    var from = Center(place);
    var to = drop == null ? from : Center(drop.Value);
    if (!Reaches(from) || !Reaches(to) || !May(item)) return Refused;
    uint down = button == "right" ? 8u : 2u, up = button == "right" ? 0x10u : 4u;
    Send.Mouse(from, 0, 0, tag);
    for (var i = 0; i < (button == "double" ? 2 : 1); i++) {
      Send.Mouse(from, down, 0, tag);
      Thread.Sleep(20);
      if (drop != null) {
        Thread.Sleep(80);
        for (var step = 1; step <= 15; step++) {
          Send.Mouse(new Native.Point { X = from.X + (to.X - from.X) * step / 15, Y = from.Y + (to.Y - from.Y) * step / 15 }, 0, 0, tag);
          Thread.Sleep(15);
        }
        Thread.Sleep(100);
      }
      Send.Mouse(to, up, 0, tag);
    }
    return Watch(item, before, "hid-events");
  }

  AutomationElement PageChoice(AutomationElement item, SelectionItemPattern selection) {
    try {
      if (mode != "act" || item.Current.IsOffscreen || !item.Current.IsEnabled ||
          item.Current.ControlType != ControlType.ListItem || string.IsNullOrWhiteSpace(item.Current.Name))
        return null;
      using (var app = Program.Find(pid))
        if (app == null || Windows.FileOf(app.Path) != "msedge") return null;
      var list = selection.Current.SelectionContainer;
      if (list == null || list.Current.ControlType != ControlType.List) return null;
      var walk = TreeWalker.RawViewWalker;
      var box = walk.GetParent(list);
      if (box != null && box.Current.ControlType == ControlType.ComboBox) {
        var expand = Control.As<ExpandCollapsePattern>(box, ExpandCollapsePattern.Pattern);
        if (expand == null || expand.Current.ExpandCollapseState != ExpandCollapseState.Expanded)
          return null;
      } else {
        box = null;
        var frame = Control.Frame(list);
        var option = Control.Frame(item);
        if (list.Current.IsOffscreen || !list.Current.IsEnabled || frame == null || option == null ||
            !frame.Value.Contains(option.Value))
          return null;
      }
      var top = AutomationElement.FromHandle(window);
      bool foundList = false, foundBox = false;
      var node = walk.GetParent(item);
      for (var depth = 0; depth < 24 && node != null && !Automation.Compare(node, top); depth++, node = walk.GetParent(node)) {
        if (node.Current.ProcessId != pid || node.Current.IsPassword) return null;
        if (Automation.Compare(node, list)) foundList = true;
        if (node.Current.ControlType == ControlType.ComboBox) {
          if (foundBox || !foundList || !Automation.Compare(node, box)) return null;
          foundBox = true;
        }
        if (node.Current.ControlType == ControlType.Document && foundList && (box == null || foundBox))
          return box ?? list;
      }
    } catch (Exception) { }
    return null;
  }

  Fields ChoosePageOption(AutomationElement item, AutomationElement field, SelectionItemPattern selection) {
    if (!InFront() || !May(item)) return Refused;
    Action press;
    Func<bool> changed;
    if (field.Current.ControlType == ControlType.List) {
      var list = Control.As<SelectionPattern>(field, SelectionPattern.Pattern);
      if (list == null || list.Current.CanSelectMultiple || selection.Current.IsSelected) return Refused;
      press = selection.Select;
      changed = () => {
        var picked = list.Current.GetSelection();
        return picked.Length == 1 && Automation.Compare(picked[0], item);
      };
    } else {
      var invoke = Control.As<InvokePattern>(item, InvokePattern.Pattern);
      var requested = item.Current.Name;
      var before = Control.Value(field);
      if (invoke == null || before == null || before == requested) return Refused;
      press = invoke.Invoke;
      changed = () => Control.Value(field) == requested;
    }
    Do(() => { if (InFront() && May(item) && InFront()) press(); });
    for (var i = 0; i < 6 && InFront(); i++) {
      Thread.Sleep(40);
      if (InFront() && changed()) return Told("ax-press", "selection_changed", true);
    }
    return Told("ax-press", "unconfirmed");
  }

  static string Lines(string text) { return text.Replace("\r\n", "\n").Replace('\r', '\n'); }
  AutomationElement ReplaceField(AutomationElement item) {
    if (role != "AXComboBox") return item;
    if (!Windows.IsDialog(window)) return null;
    var id = item.Current.AutomationId == "FileNameControlHost" ? "1001" :
      item.Current.AutomationId == "1148" ? "1148" : null;
    if (id == null) return null;
    var children = item.FindAll(TreeScope.Children, new AndCondition(
      new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Edit),
      new PropertyCondition(AutomationElement.AutomationIdProperty, id)));
    return children.Count == 1 ? children[0] : null;
  }
  bool SameField(AutomationElement item, AutomationElement field) {
    var now = ReplaceField(item);
    var bounds = Control.Frame(field);
    return now != null && Automation.Compare(now, field) && bounds != null &&
      (role != "AXComboBox" || place.Contains(bounds.Value)) &&
      field.Current.ProcessId == pid && field.Current.IsEnabled && !field.Current.IsPassword &&
      InFront() && May(item);
  }
  string WholeValue(AutomationElement field) {
    try {
      if (field.Current.IsPassword) return null;
      var value = Control.As<ValuePattern>(field, ValuePattern.Pattern);
      var text = value == null ? Control.As<TextPattern>(field, TextPattern.Pattern) : null;
      var full = value != null ? value.Current.Value : text == null ? null : text.DocumentRange.GetText(4097);
      return full != null && full.Length <= 4096 ? full : null;
    } catch (Exception) { return null; }
  }
  bool HasFocus(AutomationElement field) {
    var focused = Focused();
    return focused != null && Automation.Compare(focused, field) && field.Current.HasKeyboardFocus;
  }
  Fields ReplaceText(AutomationElement item, string text) {
    if (mode != "act" || action != "type_text" || (role != "AXTextArea" && text.Contains("\n")) ||
        text.IndexOf("[redacted]", StringComparison.OrdinalIgnoreCase) >= 0) return Refused;
    var field = ReplaceField(item);
    if (field == null || !SameField(item, field)) return Refused;
    var before = WholeValue(field);
    if (before == null) return Refused;
    if (Lines(before) == text) return Told("ax-value", "unconfirmed");
    var value = Control.As<ValuePattern>(field, ValuePattern.Pattern);
    if (value != null) {
      if (value.Current.IsReadOnly || !SameField(item, field) || WholeValue(field) != before) return Refused;
      try {
        value.SetValue(text.Replace("\n", "\r\n"));
      } catch (NotSupportedException) {
        if (!SameField(item, field) || WholeValue(field) != before) return Told("ax-value", "unconfirmed");
        return ReplaceUsingSelection(item, field, before, text);
      } catch (Exception) {
        return Told("ax-value", "unconfirmed");
      }
      return ReadReplacement(item, field, text, "ax-value");
    }
    return ReplaceUsingSelection(item, field, before, text);
  }
  Fields ReplaceUsingSelection(AutomationElement item, AutomationElement field, string before, string text) {
    var pattern = Control.As<TextPattern>(field, TextPattern.Pattern);
    if (pattern == null || !SameField(item, field) || WholeValue(field) != before) return Refused;
    var typed = text;
    try {
      var range = pattern.DocumentRange;
      if (text.Contains("\n")) range = ChangedLine(range, Lines(before), text, out typed);
      if (range == null || string.IsNullOrEmpty(typed)) return Refused;
      field.SetFocus();
      if (!SameField(item, field) || WholeValue(field) != before || !HasFocus(field)) return Refused;
      range.Select();
      var selection = pattern.GetSelection();
      if (selection.Length != 1 ||
          selection[0].CompareEndpoints(TextPatternRangeEndpoint.Start, range, TextPatternRangeEndpoint.Start) != 0 ||
          selection[0].CompareEndpoints(TextPatternRangeEndpoint.End, range, TextPatternRangeEndpoint.End) != 0 ||
          !SameField(item, field) || WholeValue(field) != before || !HasFocus(field)) return Refused;
    } catch (Exception) { return Refused; }
    if (!Send.Text(typed, tag)) return Told("pid-events", "unconfirmed");
    return ReadReplacement(item, field, text, "pid-events");
  }
  static TextPatternRange ChangedLine(TextPatternRange document, string before, string after, out string typed) {
    typed = null;
    var oldLines = before.Split('\n');
    var newLines = after.Split('\n');
    if (oldLines.Length != newLines.Length) return null;
    var changed = -1;
    for (var i = 0; i < oldLines.Length; i++) {
      if (oldLines[i] == newLines[i]) continue;
      if (changed >= 0) return null;
      changed = i;
    }
    if (changed < 0 || string.IsNullOrEmpty(oldLines[changed])) return null;
    var line = document.FindText(oldLines[changed], false, false);
    if (line == null || line.GetText(4097) != oldLines[changed]) return null;
    var prefix = document.Clone();
    var suffix = document.Clone();
    prefix.MoveEndpointByRange(TextPatternRangeEndpoint.End, line, TextPatternRangeEndpoint.Start);
    suffix.MoveEndpointByRange(TextPatternRangeEndpoint.Start, line, TextPatternRangeEndpoint.End);
    var earlier = changed == 0 ? "" : string.Join("\n", oldLines.Take(changed)) + "\n";
    var later = changed + 1 == oldLines.Length ? "" : "\n" + string.Join("\n", oldLines.Skip(changed + 1));
    if (Lines(prefix.GetText(4097)) != earlier || Lines(suffix.GetText(4097)) != later) return null;
    typed = newLines[changed];
    return line;
  }
  Fields ReadReplacement(AutomationElement item, AutomationElement field, string text, string via) {
    for (var i = 0; i < 15 && InTime(1200); i++) {
      Thread.Sleep(30);
      if (!InFront() || field.Current.IsPassword) break;
      var now = ReplaceField(item);
      if (now == null || !Automation.Compare(now, field) || !Fits(item)) break;
      var current = WholeValue(field);
      if (current != null && Lines(current) == text) return Told(via, "value_changed", true);
    }
    return Told(via, "unconfirmed");
  }
  Fields Type(AutomationElement item) {
    var text = Lines(Tools.Text(request, "text") ?? "");
    if (text.Length == 0 || text.Length > 4096 || text.Any(c => char.IsControl(c) && c != '\n')) return Refused;
    if (action != "paste" && !Control.IsText(role)) return Refused;
    if (text.Contains("\n") && role == "AXTextField") return Refused;
    if (Tools.Get(request, "replace", false)) return ReplaceText(item, text);
    var before = Control.Value(item);
    if (before == null) return Refused;
    if (mode == "background") {
      var value = Control.As<ValuePattern>(item, ValuePattern.Pattern);
      // Behind other windows only an empty field is filled: where the cursor is cannot be told.
      if (value == null || value.Current.IsReadOnly || before.Trim().Length > 0 || !May(item)) return Refused;
      Do(() => value.SetValue(text.Replace("\n", "\r\n")));
      return Written(item, before, text, "ax-value");
    }
    if (!item.Current.HasKeyboardFocus) {
      if (!May(item)) return Refused;
      Do(item.SetFocus);
      for (var i = 0; i < 10 && !item.Current.HasKeyboardFocus; i++) Thread.Sleep(20);
    }
    var via = action == "paste" ? "paste-protected" : "pid-events";
    var first = true;
    foreach (var part in Parts(text)) {
      if (!InFront() || !item.Current.HasKeyboardFocus || item.Current.IsPassword || !(first ? May(item) : InTime(900))) return first ? Refused : Told(via, "unconfirmed");
      if (!Send.Text(part, tag)) return first ? Refused : Told(via, "unconfirmed");
      first = false;
    }
    return Written(item, before, text, via);
  }
  static IEnumerable<string> Parts(string text) {
    foreach (Match part in Regex.Matches(text, "\n|[^\n]{1,100}[\uDC00-\uDFFF]?")) yield return part.Value;
  }
  static int Count(string text, string part) {
    var count = 0;
    for (var at = text.IndexOf(part, StringComparison.Ordinal); at >= 0; at = text.IndexOf(part, at + 1, StringComparison.Ordinal)) count++;
    return count;
  }
  Fields Written(AutomationElement item, string before, string text, string via) {
    var old = Count(Lines(before), text);
    for (var i = 0; i < 15 && InTime(1200); i++) {
      Thread.Sleep(30);
      var now = Control.Value(item);
      if (now != null && now != before && (Count(Lines(now), text) > old || Lines(now).Trim() == text.Trim())) return Told(via, "value_changed", true);
    }
    return Told(via, "unconfirmed");
  }
}

static class Draft {
  static AutomationElement Field(IntPtr window, Fields draft, AutomationElement focused, bool keys) {
    var place = Tools.Bounds(Tools.Get<Fields>(draft, "bounds", null));
    var role = Tools.Text(draft, "role");
    if (place == null || !Control.IsText(role) || Tools.Hash(Windows.Title(window)) != Tools.Text(draft, "title")) return null;
    var field = keys ? focused : Control.Inside(window, place.Value, role, Tools.NowNs() + 400000000L);
    return field != null && Control.Fits(field, role) && Tools.Near(Control.Frame(field) ?? Rect.Empty, place.Value) &&
      Control.Matches(field, Tools.Get<Fields>(draft, "identity", null)) ? field : null;
  }
  public static bool Matches(IntPtr window, Fields draft, AutomationElement focused, bool keys) {
    try {
      var field = Field(window, draft, focused, keys);
      if (field == null || Tools.Hash(Control.Value(field)) != Tools.Text(draft, "text")) return false;
      return !Tools.Get(draft, "plainMessage", false) || OnlyText(field);
    } catch (Exception) { return false; }
  }
  public static string Message(IntPtr window, Fields draft, int pid) {
    var field = Field(window, draft, null, false);
    if (field == null || !Plain(field, pid)) return null;
    var desktop = AutomationElement.FromHandle(window);
    var page = TreeWalker.RawViewWalker.GetParent(field);
    for (int n = 0; page != null && n < 32 && !Automation.Compare(page, desktop); n++) {
      if (page.Current.ControlType == ControlType.Document) {
        if (page.Current.IsOffscreen || page.Current.IsPassword) return null;
        var region = Control.Frame(page);
        var bounds = Control.Frame(field);
        if (region == null || bounds == null || !region.Value.Contains(bounds.Value)) return null;
        var value = Control.As<ValuePattern>(field, ValuePattern.Pattern);
        var pattern = value == null ? Control.As<TextPattern>(field, TextPattern.Pattern) : null;
        var text = value != null ? value.Current.Value : pattern == null ? null : pattern.DocumentRange.GetText(20001);
        return text != null && text.Length <= 20000 && Plain(field, pid) && OnlyText(field) &&
          Control.Matches(field, Tools.Get<Fields>(draft, "identity", null)) ? text : null;
      }
      page = TreeWalker.RawViewWalker.GetParent(page);
    }
    return null;
  }
  static bool Plain(AutomationElement field, int pid) {
    var info = field.Current;
    return info.ProcessId == pid && !info.IsPassword && !info.IsOffscreen && info.IsEnabled &&
      (info.ControlType == ControlType.Edit || info.ControlType == ControlType.Document);
  }
  static bool OnlyText(AutomationElement field) {
    var walk = TreeWalker.RawViewWalker;
    var children = walk.GetFirstChild(field);
    for (var count = 0; children != null; count++) {
      if (count >= 64 || children.Current.ControlType != ControlType.Text ||
          children.Current.IsPassword || walk.GetFirstChild(children) != null) return false;
      children = walk.GetNextSibling(children);
    }
    var pattern = Control.As<TextPattern>(field, TextPattern.Pattern);
    return pattern == null || pattern.DocumentRange.GetChildren().All(child =>
      child.Current.ControlType == ControlType.Text && !child.Current.IsPassword &&
      walk.GetFirstChild(child) == null);
  }
}

/** Shortcuts arrive in the words of the Mac: cmd is Ctrl here and opt is Alt. */
static class Keys {
  static readonly Dictionary<string, ushort> Named = new Dictionary<string, ushort> {
    { "return", 0x0d }, { "enter", 0x0d }, { "tab", 9 }, { "space", 0x20 }, { "delete", 8 }, { "backspace", 8 }, { "forwarddelete", 0x2e },
    { "escape", 0x1b }, { "home", 0x24 }, { "end", 0x23 }, { "pageup", 0x21 }, { "pagedown", 0x22 }, { "up", 0x26 }, { "down", 0x28 },
    { "left", 0x25 }, { "right", 0x27 }, { "=", 0xbb }, { "-", 0xbd }, { "[", 0xdb }, { "]", 0xdd }, { ",", 0xbc }, { ".", 0xbe }, { "/", 0xbf },
  };
  public static bool Read(string keys, List<ushort> held, out ushort key) {
    key = 0;
    if (string.IsNullOrEmpty(keys)) return false;
    if (keys == "cmd+[" || keys == "cmd+]") { held.Add(0x12); key = (ushort)(keys == "cmd+[" ? 0x25 : 0x27); return true; }
    var parts = keys.Split('+');
    var last = parts[parts.Length - 1];
    var before = parts.Take(parts.Length - 1).ToArray();
    int f;
    if (last.Length == 1 && ((last[0] >= 'a' && last[0] <= 'z') || (last[0] >= '0' && last[0] <= '9'))) key = char.ToUpperInvariant(last[0]);
    else if (last.StartsWith("f") && int.TryParse(last.Substring(1), out f) && f >= 1 && f <= 12) key = (ushort)(0x6f + f);
    else if (!Named.TryGetValue(last, out key)) return false;
    foreach (var name in before) {
      var one = name == "cmd" || name == "ctrl" ? (ushort)0x11 : name == "opt" ? (ushort)0x12 : name == "shift" ? (ushort)0x10 : (ushort)0;
      if (one == 0) return false;
      if (!held.Contains(one)) held.Add(one);
    }
    // The rules for typed text read cmd. The same key under ctrl would pass them unread.
    if (before.Contains("ctrl") && last != "tab") return false;
    // Start, the task manager and the window switcher belong to the person.
    if (last == "escape" && held.Count > 0) return false;
    return !(held.Contains(0x12) && last == "tab");
  }
}

static class Picture {
  static bool Permitted(IntPtr window, Program process, Rect frame, string title, long[] excluded) {
    uint affinity;
    if (!process.Alive || Guard.Away() || Windows.Front() != window ||
        Windows.PidOf(window) != process.Pid || Windows.Frame(window) != frame ||
        Windows.Title(window) != title ||
        !Native.GetWindowDisplayAffinity(window, out affinity) || affinity != 0) return false;
    var focus = AutomationElement.FocusedElement;
    if (focus == null || focus.Current.IsPassword) return false;
    var top = Native.GetTopWindow(IntPtr.Zero);
    for (int n = 0; n < 512 && top != IntPtr.Zero; n++, top = Native.GetWindow(top, 2)) {
      if (top == window) return true;
      if (!Native.IsWindowVisible(top) || Native.IsIconic(top)) continue;
      if (excluded.Contains(top.ToInt64()) && Windows.PidOf(top) == Tools.Owner) continue;
      var other = Windows.Frame(top);
      if (other == null || other.Value.IntersectsWith(frame)) return false;
    }
    return false;
  }

  public static int Take() {
    try {
      var request = Tools.Json.Deserialize<Fields>(Console.In.ReadLine() ?? "{}");
      var target = Tools.Get<Fields>(request, "process", null);
      var pid = Tools.Get(target, "pid", 0);
      var window = new IntPtr(Tools.Get(request, "windowId", 0L));
      if (pid <= 1 || pid == Tools.Owner || Tools.Owner != Tools.Get(request, "excludedProcess", 0) ||
          window == IntPtr.Zero || Tools.Get(request, "grid", true)) return 1;
      var excluded = Tools.Json.ConvertToType<long[]>(request["excludedWindows"]);
      var protectedApps = Tools.Json.ConvertToType<string[]>(request["protectedApps"]);
      var frame = Tools.Bounds(Tools.Get<Fields>(request, "windowFrame", null));
      var crop = Tools.Bounds(Tools.Get<Fields>(request, "bounds", null));
      if (excluded.Contains(window.ToInt64()) || frame == null || crop == null ||
          !frame.Value.Contains(crop.Value)) return 1;
      var title = Windows.Title(window);
      using (var process = Program.Find(pid))
      using (var app = Windows.AppOf(window)) {
        if (process == null || app == null || process.StartTime != Tools.Text(target, "startTime") ||
            protectedApps.Contains(Windows.FileOf(app.Path), StringComparer.OrdinalIgnoreCase) ||
            !Permitted(window, process, frame.Value, title, excluded)) return 1;
        Native.Box box;
        if (!Native.GetWindowRect(window, out box)) return 1;
        int width = box.Right - box.Left, height = box.Bottom - box.Top;
        if (width < 1 || height < 1 || width > 8192 || height > 8192 || (long)width * height > 16777216) return 1;
        var area = System.Drawing.Rectangle.FromLTRB(
          (int)Math.Ceiling(crop.Value.Left) - box.Left, (int)Math.Ceiling(crop.Value.Top) - box.Top,
          (int)Math.Floor(crop.Value.Right) - box.Left, (int)Math.Floor(crop.Value.Bottom) - box.Top);
        if (area.Width <= 0 || area.Height <= 0 || area.Left < 0 || area.Top < 0 ||
            area.Right > width || area.Bottom > height) return 1;
        var format = System.Drawing.Imaging.PixelFormat.Format24bppRgb;
        using (var image = new System.Drawing.Bitmap(width, height, format)) {
          using (var graphics = System.Drawing.Graphics.FromImage(image)) {
            var dc = graphics.GetHdc();
            try { if (!Native.PrintWindow(window, dc, 2)) return 1; }
            finally { graphics.ReleaseHdc(dc); }
          }
          Native.Box after;
          if (!Native.GetWindowRect(window, out after) || !box.Equals(after) ||
              !Permitted(window, process, frame.Value, title, excluded)) return 1;
          using (var part = image.Clone(area, format))
          using (var output = new MemoryStream()) {
            part.Save(output, System.Drawing.Imaging.ImageFormat.Png);
            if (output.Length > 24 * 1024 * 1024) return 1;
            output.WriteTo(Console.OpenStandardOutput());
          }
        }
      }
      return 0;
    } catch (Exception) { return 1; }
  }
}

static class Skyberga {
  static int Ask(string[] args, string pageApps) {
    var pid = 0;
    long id = 0;
    if (args.Length == 3) { if (!int.TryParse(args[1], out pid) || !long.TryParse(args[2], out id) || pid <= 1 || id <= 0) return 1; }
    else if (args.Length != 1) return 1;
    if (args[0] == "--focus") return Focus(pid, id);
    if (args[0] == "--page-headings") {
      var proof = Windows.Headings(pid, id);
      if (proof == null) return 1;
      Tools.Print(proof);
      return 0;
    }
    var result = Windows.Surface(pid, id, pageApps);
    if (result == null) return 1;
    Tools.Print(result);
    return 0;
  }
  /** The control that takes the next key, for the fixed lock. Role and names only, never what is in it. */
  static int Focus(int pid, long id) {
    var window = new IntPtr(id);
    if (pid <= 1 || Windows.PidOf(window) != pid || Windows.Front() != window) return 1;
    Fields result;
    try {
      // The bar holds the keyboard for now, so what takes the next key cannot be told.
      Windows.Raise(window);
      var item = AutomationElement.FocusedElement;
      if (item == null || item.Current.ProcessId != pid) result = new Fields { { "focus", "error" }, { "code", 1 } };
      else {
        var role = Control.Role(item);
        result = new Fields { { "focus", item.Current.NativeWindowHandle == id ? "none" : "control" }, { "role", role } };
        var name = item.Current.Name;
        if (role != "AXSecureTextField" && !string.IsNullOrEmpty(name)) result["label"] = name.Length > 512 ? name.Substring(0, 512) : name;
      }
    } catch (Exception) { result = new Fields { { "focus", "error" }, { "code", 2 } }; }
    Tools.Print(result);
    return 0;
  }
  static void Follow(string pageApps, bool asked) {
    var owner = Program.Find(Tools.Owner);
    if (!asked) {
      while (owner != null && owner.Alive) {
        var at = (long)(DateTime.UtcNow - new DateTime(1970, 1, 1)).TotalMilliseconds;
        Tools.Print(new Fields { { "at", at }, { "surface", Windows.Surface(0, 0, pageApps) } });
        Thread.Sleep(80);
      }
      return;
    }
    // Each line is a number to answer with, and then the process and the window when it is not the one in front.
    string line;
    while ((line = Console.In.ReadLine()) != null) {
      var parts = line.Split(' ');
      int id, pid = 0;
      long window = 0;
      if (!int.TryParse(parts[0], out id) || id <= 0) return;
      if (parts.Length != 1 && (parts.Length != 3 || !int.TryParse(parts[1], out pid) || !long.TryParse(parts[2], out window) || pid <= 1 || window <= 0)) return;
      Tools.Print(new Fields { { "at", id }, { "surface", Windows.Surface(pid, window, pageApps) } });
    }
  }
  static int Execute() {
    // Loads what the first look needs before the clock starts.
    try { var warm = AutomationElement.RootElement.Current.Name; } catch (Exception) { }
    Console.Out.Write("ready " + Tools.NowNs() + "\n");
    Console.Out.Flush();
    var line = Console.In.ReadLine();
    if (line == null) return 1;
    Fields result;
    try { result = new Executor(Tools.Json.Deserialize<Fields>(line)).Run(); }
    catch (Exception error) { Console.Error.WriteLine(error); result = new Fields { { "verified", false }, { "via", "pid-events" }, { "observedSummary", "unconfirmed" } }; }
    Tools.Print(result);
    // The app closes this process once it has read the answer and the guard let go of it.
    Console.In.ReadLine();
    return 0;
  }
  /** The apps of the Start menu: the name shown, the id that opens it and the file it runs, when it says so. */
  static dynamic AppsFolder() {
    dynamic shell = Activator.CreateInstance(Type.GetTypeFromProgID("Shell.Application"));
    return shell.NameSpace("shell:AppsFolder").Items();
  }
  static int Apps() {
    var found = new List<Fields>();
    foreach (dynamic item in AppsFolder()) {
      string target = null;
      try { target = item.ExtendedProperty("System.Link.TargetParsingPath") as string; } catch (Exception) { }
      var file = "";
      try { if (!string.IsNullOrEmpty(target)) file = Windows.FileOf(target); } catch (Exception) { }
      found.Add(new Fields { { "name", (string)item.Name }, { "id", (string)item.Path }, { "file", file } });
    }
    Tools.Print(found);
    return 0;
  }
  /** Opens one of those apps, or brings the window it already has to the front. */
  static int Open(string id, string file, string name) {
    var window = Windows.Of(file, name);
    if (window != IntPtr.Zero) {
      if (Native.IsIconic(window)) Native.ShowWindow(window, 9);
      return Windows.Raise(window) ? 0 : 1;
    }
    foreach (dynamic item in AppsFolder()) {
      if ((string)item.Path != id) continue;
      Send.Nudge();
      item.InvokeVerb();
      return 0;
    }
    return 1;
  }
  /** The shell answers only to a thread of its own kind. */
  static int Shell(Func<int> what) {
    var code = 1;
    var thread = new Thread(() => { try { code = what(); } catch (Exception error) { Console.Error.WriteLine(error); } });
    thread.SetApartmentState(ApartmentState.STA);
    thread.Start();
    thread.Join();
    return code;
  }
  static int CheckDraft() {
    var probe = Tools.Json.Deserialize<Fields>(Console.In.ReadLine() ?? "{}");
    var window = new IntPtr(Tools.Get(probe, "windowId", 0L));
    var pid = Tools.Get(probe, "pid", 0);
    using (var app = Program.Find(pid)) {
      if (app == null || app.StartTime != Tools.Text(probe, "startTime") || Windows.PidOf(window) != pid || Windows.Front() != window) return 1;
    }
    var keys = Tools.Text(probe, "keys") != null;
    if (!Draft.Matches(window, Tools.Get<Fields>(probe, "draft", null), keys ? AutomationElement.FocusedElement : null, keys)) return 1;
    Console.Out.Write("match\n");
    return 0;
  }
  static int ReadMessage() {
    try {
      var input = Console.In.ReadLine() ?? "";
      if (input.Length == 0 || input.Length > 4096) return 1;
      var probe = Tools.Json.Deserialize<Fields>(input);
      var draft = Tools.Get<Fields>(probe, "draft", null);
      var pid = Tools.Get(probe, "pid", 0);
      var window = new IntPtr(Tools.Get(probe, "windowId", 0L));
      var tab = Tools.Text(probe, "tab");
      if (draft == null || string.IsNullOrEmpty(tab) || Tools.Get(probe, "behind", true)) return 1;
      using (var app = Program.Find(pid)) {
        if (app == null || app.StartTime != Tools.Text(probe, "startTime")) return 1;
        Func<bool> samePage = () => {
          if (!app.Alive || Guard.Away() || Windows.Front() != window || Windows.PidOf(window) != pid) return false;
          var active = Windows.Surface(pid, window.ToInt64(), "^msedge$");
          var stepTab = Tools.Text(active, "stepTab");
          return stepTab != null && Tools.Text(active, "bundleId") == "msedge" &&
            app.StartTime + "/" + stepTab == tab &&
            Tools.Hash(Tools.Text(active, "windowTitle")) == Tools.Text(draft, "title");
        };
        if (!samePage()) return 1;
        var message = Draft.Message(window, draft, pid);
        if (message == null || !samePage()) return 1;
        Tools.Print(new Fields { { "text", message } });
        return 0;
      }
    } catch (Exception) { return 1; }
  }

  [MTAThread]
  static int Main(string[] args) {
    Native.SetProcessDpiAwarenessContext(new IntPtr(-4));
    Console.SetIn(new StreamReader(Console.OpenStandardInput(), new UTF8Encoding(false)));
    Console.SetOut(new StreamWriter(Console.OpenStandardOutput(), new UTF8Encoding(false)));
    if (args.Length == 0) return Execute();
    string pageApps = null;
    var flag = Array.IndexOf(args, "--pages");
    if (flag > 0) { if (flag + 2 != args.Length) return 1; pageApps = args[flag + 1]; args = args.Take(flag).ToArray(); }
    switch (args[0]) {
      case "--surface": case "--focus": case "--page-headings": return Done(Ask(args, pageApps));
      case "--watch-surface": Follow(pageApps, false); return 0;
      case "--probe-surface": Follow(pageApps, true); return 0;
      case "--release-input": return Send.Clean(new uint[0]) ? 0 : 1;
      case "--edge-context": {
        var context = Windows.EdgeContext();
        if (context == null) return 1;
        Tools.Print(context);
        return 0;
      }
      case "--focus-edge":
        try { return Windows.FocusEdge(Tools.Json.Deserialize<Fields>(Console.In.ReadLine() ?? "{}")) ? 0 : 1; }
        catch (Exception) { return 1; }
      case "--written": return 0;
      case "--give-back": return Windows.GiveBack() ? 0 : 1;
      case "--capture": return Picture.Take();
      case "--apps": return Done(Shell(Apps));
      case "--open": return args.Length == 4 ? Shell(() => Open(args[1], args[2], args[3])) : 1;
      case "--running": return args.Length == 3 && Windows.Of(args[1], args[2]) != IntPtr.Zero ? 0 : 1;
      case "--check-draft": return Done(CheckDraft());
      case "--read-message": return Done(ReadMessage());
    }
    if (!Path.IsPathRooted(args[0])) return 64;
    new Guard().Run();
    return 0;
  }
  static int Done(int code) { Console.Out.Flush(); return code; }
}
