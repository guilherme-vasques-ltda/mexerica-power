# Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import ctypes as c
import json
import os
from pathlib import Path
import re
import sys
import time


def tell(**fields):
    print(json.dumps(fields, ensure_ascii=False, separators=(',', ':')), flush=True)


def proc(pid):
    return Path('/proc', str(pid))


def process(pid):
    fields = (proc(pid) / 'stat').read_text().rsplit(')', 1)[1].split()
    return int(fields[1]), fields[19]


def bind(lib, name, result, *args):
    fn = getattr(lib, name)
    fn.restype = result
    fn.argtypes = args
    return fn


ptr, integer, word = c.c_void_p, c.c_int, c.c_ulong
ref = c.byref
if (os.getenv('WAYLAND_DISPLAY') or os.getenv('XDG_SESSION_TYPE', '').lower() == 'wayland' or
        not re.fullmatch(r'(?:unix)?:\d+(?:\.\d+)?', os.getenv('DISPLAY', ''))):
    sys.exit(1)
x = c.CDLL('libX11.so.6')
display = bind(x, 'XOpenDisplay', ptr, c.c_char_p)(None)
if not display:
    sys.exit(1)
root = bind(x, 'XDefaultRootWindow', word, ptr)(display)
atom = bind(x, 'XInternAtom', word, ptr, c.c_char_p, integer)
read_property = bind(x, 'XGetWindowProperty', integer, ptr, word, word, c.c_long,
                     c.c_long, integer, word, ptr, ptr, ptr, ptr, ptr)
free = bind(x, 'XFree', integer, ptr)
geometry = bind(x, 'XGetGeometry', integer, ptr, word, ptr, ptr, ptr, ptr, ptr, ptr, ptr)
translate = bind(x, 'XTranslateCoordinates', integer, ptr, word, word, integer,
                 integer, ptr, ptr, ptr)
pointer = bind(x, 'XQueryPointer', integer, ptr, word, ptr, ptr, ptr, ptr, ptr, ptr, ptr)
owner = os.getppid()
pages = sys.argv[sys.argv.index('--pages') + 1] if '--pages' in sys.argv else None


def prop(window, name):
    kind, count, left, bits, data = word(), word(), word(), integer(), ptr()
    if read_property(display, window, atom(display, name, 0), 0, 1024, 0, 0,
                     ref(kind), ref(bits), ref(count), ref(left), ref(data)):
        return None
    if not data.value:
        return None
    try:
        if not left.value and count.value:
            if bits.value == 32 and count.value == 1:
                return c.cast(data, c.POINTER(word))[0]
            if bits.value == 8:
                return c.string_at(data, count.value).decode('utf-8', 'replace').rstrip('\0')
    finally:
        free(data)


def active():
    return prop(root, b'_NET_ACTIVE_WINDOW')


def window_pid(window):
    value = prop(window, b'_NET_WM_PID') if window else None
    return value if isinstance(value, int) and value > 1 else None


def frame(window):
    parent, left, top, width, height, border, depth = (word(), *(integer() for _ in range(6)))
    if not geometry(display, window, ref(parent), ref(left), ref(top), ref(width),
                    ref(height), ref(border), ref(depth)) or parent.value != root:
        return None
    if not translate(display, window, root, 0, 0, ref(left), ref(top), ref(parent)):
        return None
    return dict(x=left.value, y=top.value, width=width.value, height=height.value)


def cursor():
    parent, child, left, top, tx, ty, mask = word(), word(), *(integer() for _ in range(5))
    if pointer(display, root, ref(parent), ref(child), ref(left), ref(top),
               ref(tx), ref(ty), ref(mask)):
        return left.value, top.value, mask.value
    return None


def covers(window, left, top):
    current = root
    child, tx, ty = word(), integer(), integer()
    for _ in range(16):
        if not translate(display, root, current, int(left), int(top), ref(tx), ref(ty), ref(child)):
            break
        if not child.value:
            break
        if child.value == window:
            return window_pid(window) == owner
        current = child.value
    return False


class ClientMessage(c.Structure):
    _fields_ = [('kind', integer), ('serial', word), ('sent', integer), ('display', ptr),
                ('window', word), ('message', word), ('format', integer), ('data', word * 5)]


def give_back(previous, hud):
    if not previous or not hud or active() != hud or window_pid(hud) != owner:
        return
    app = surface(previous['appPid'], previous['windowId'])
    if not app or app['identity'] != previous['identity'] or active() != hud:
        return
    event = (word * 24)()
    message = ClientMessage.from_buffer(event)
    message.kind = 33
    message.window = app['windowId']
    message.message = atom(display, b'_NET_ACTIVE_WINDOW', 0)
    message.format = 32
    message.data[0] = 1
    message.data[2] = hud
    bind(x, 'XSendEvent', integer, ptr, word, integer, word, ptr)(display, root, 0, 0x180000, ref(event))
    bind(x, 'XFlush', integer, ptr)(display)


def surface(expected=None, target=None):
    window = target or active()
    pid = window_pid(window)
    if not pid or pid == owner or (expected and expected != pid):
        return None
    try:
        if proc(pid).stat().st_uid != os.getuid():
            return None
        exe = (proc(pid) / 'exe').readlink().name
        _, start = process(pid)
        name = (prop(window, b'WM_CLASS') or exe).split('\0')[-1]
        title = prop(window, b'_NET_WM_NAME') or prop(window, b'WM_NAME')
        rect = frame(window)
        if not isinstance(title, str) or not title or not rect or window_pid(window) != pid:
            return None
        if exe.lower() in {'gnome-control-center', 'systemsettings', 'systemsettings5',
                           'seahorse', 'polkit-gnome-authentication-agent-1', 'ksecretd',
                           'gnome-keyring-daemon', 'kwalletmanager5', 'keepassxc', 'gcr-prompter'}:
            return None
        if pages and re.search(pages, exe + ' ' + name, re.I):
            return None
        return dict(appPid=pid, windowId=window, bundleId=exe, appName=name, windowTitle=title,
                    startTime=start, identity=f'{pid}:{start}:{window}:{title}',
                    focused=window == active(), windowFrame=rect)
    except (OSError, ValueError, AttributeError):
        return None


def watch():
    while os.getppid() == owner:
        tell(at=int(time.time() * 1000), surface=surface())
        time.sleep(.08)


def probe():
    for line in sys.stdin:
        fields = [int(value) for value in line.split()]
        if len(fields) not in (1, 3) or any(value <= 0 for value in fields):
            return
        tell(at=fields[0], surface=surface(*fields[1:]))
