#!/usr/bin/python3 -I
# Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import json
import os
from pathlib import Path
import select
import signal
import sys
import time


sys.path.insert(0, str(Path(__file__).resolve().parent))
from x11_surface import (active, bind, c, covers, cursor, display, give_back, integer, owner, pages, probe,
                         proc, process, ptr, ref, root, surface, tell, watch, window_pid, word, x)


class Cookie(c.Structure):
    _fields_ = [('kind', integer), ('serial', word), ('sent', integer), ('display', ptr),
                ('extension', integer), ('event', integer), ('cookie', c.c_uint), ('data', ptr)]


class Raw(c.Structure):
    _fields_ = Cookie._fields_[:6] + [('time', word), ('device', integer), ('source', integer),
                                    ('detail', integer), ('flags', integer)]


class Mask(c.Structure):
    _fields_ = [('device', integer), ('length', integer), ('bits', ptr)]


class Device(c.Structure):
    _fields_ = [('id', integer), ('name', c.c_char_p)]


class Guard:
    def __init__(self):
        self.scope = dict(sessionId='skyberga-inactive', generation=0)
        self.phase = 'idle'
        self.armed = None
        self.paused = False
        self.busy = self.escape = 0
        self.last = None
        self.beat = time.monotonic()
        self.hud = None
        self.previous = self.foreground = None
        self.pressing = False
        self.fd = bind(x, 'XConnectionNumber', integer, ptr)(display)
        self.escape_code = bind(x, 'XKeysymToKeycode', c.c_ubyte, ptr, word)(display, 0xff1b)
        self.pending = bind(x, 'XPending', integer, ptr)
        self.next = bind(x, 'XNextEvent', integer, ptr, ptr)
        self.get = bind(x, 'XGetEventData', integer, ptr, ptr)
        self.release = bind(x, 'XFreeEventData', None, ptr, ptr)
        xi = c.CDLL('libXi.so.6')
        self.opcode, major, minor = integer(), integer(2), integer()
        query = bind(x, 'XQueryExtension', integer, ptr, c.c_char_p, ptr, ptr, ptr)
        version = bind(xi, 'XIQueryVersion', integer, ptr, ptr, ptr)
        register = bind(xi, 'XISelectEvents', integer, ptr, word, ptr, integer)
        self.device = bind(xi, 'XIQueryDevice', c.POINTER(Device), ptr, integer, ptr)
        self.free_device = bind(xi, 'XIFreeDeviceInfo', None, ptr)
        bits = c.c_uint((1 << 13) | (1 << 15) | (1 << 16))
        mask = Mask(1, c.sizeof(bits), c.addressof(bits))
        if (not self.escape_code or not hasattr(os, 'pidfd_open') or
                not query(display, b'XInputExtension', ref(self.opcode), ref(integer()), ref(integer())) or
                version(display, ref(major), ref(minor)) or register(display, root, ref(mask), 1)):
            sys.exit(1)
        bind(x, 'XSync', integer, ptr, integer)(display, 0)

    def health(self):
        busy = time.monotonic() < self.busy
        if self.last != busy:
            self.last = busy
            tell(kind='health', tapActive=True, secureInput=False, human=busy)

    def physical(self, source):
        count = integer()
        item = self.device(display, source, ref(count))
        if not item:
            return False
        try:
            return count.value == 1 and b'XTEST' not in item.contents.name
        finally:
            self.free_device(item)

    def stop(self):
        if self.armed:
            fd, _, _ = self.armed
            try:
                signal.pidfd_send_signal(fd, signal.SIGKILL)
                if not select.select([fd], [], [], 1)[0]:
                    sys.exit(1)
            except ProcessLookupError:
                pass
            finally:
                os.close(fd)
                self.armed = None

    def pause(self, kind):
        self.paused = True
        self.stop()
        tell(kind='event', event=dict(self.scope, type=kind, timestamp=int(time.time()*1000),
                                     source='watchdog' if kind == 'tapLost' else 'eventTap'))

    def arm(self, msg):
        if (self.armed or self.paused or self.phase not in ('acting', 'observing') or
                time.monotonic() < self.busy or time.monotonic() - self.beat > .75):
            return False
        pid = msg['pid']
        try:
            fd = os.pidfd_open(pid)
            try:
                if (process(pid)[0] != owner or
                        not (proc(pid) / 'exe').samefile(Path(__file__).with_name('cua-driver'))):
                    return False
                self.armed = (fd, pid, msg.get('eventTag'))
                return True
            finally:
                if not self.armed:
                    os.close(fd)
        except OSError:
            return False

    def command(self, msg):
        op = msg['op']
        here = all(msg.get(k) == v for k, v in self.scope.items())
        if op == 'heartbeat':
            self.beat = time.monotonic()
            return
        if op == 'scope':
            if msg['generation'] < self.scope['generation']:
                return
            if not here:
                self.stop()
                self.paused = False
                self.scope = {k: msg[k] for k in self.scope}
            self.phase = msg['phase']
            return
        if op == 'hud':
            self.hud = (msg.get('hud') or {}).get('windowId')
            if not self.hud:
                self.previous = self.foreground = None
            return
        if op == 'giveBack':
            if here:
                give_back(self.previous, self.hud)
            return
        if op == 'chord':
            return
        ok = False
        if op == 'recover' or op == 'revoke':
            self.stop()
            self.paused = op == 'revoke'
            self.health()
            ok = True
        elif op == 'arm' and here:
            ok = self.arm(msg)
        elif op == 'hudAt' and here and self.hud:
            ok = covers(self.hud, msg['x'], msg['y'])
        elif op == 'disarm' and here and self.armed:
            fd, pid, tag = self.armed
            if pid == msg['pid'] and tag == msg.get('eventTag'):
                ok = not select.select([fd], [], [], 0)[0]
                os.close(fd)
                self.armed = None
        tell(kind='ack', id=msg['id'], ok=ok)

    def inputs(self):
        event = (word * 24)()
        while self.pending(display):
            self.next(display, ref(event))
            cookie = Cookie.from_buffer(event)
            if cookie.kind != 35 or cookie.extension != self.opcode.value or not self.get(display, ref(cookie)):
                continue
            try:
                raw = Raw.from_address(cookie.data)
                now = time.monotonic()
                if cookie.event == 13 and raw.detail == self.escape_code:
                    if raw.flags & (1 << 16):
                        continue
                    if now - self.escape <= .4:
                        self.escape = 0
                        self.pause('escape')
                        continue
                    self.escape = now
                if cookie.event in (15, 16):
                    at = cursor()
                    on_bar = self.hud and at and covers(self.hud, *at[:2])
                    if raw.detail == 1:
                        counts = on_bar and self.physical(raw.source)
                        if cookie.event == 16 and self.pressing and counts:
                            tell(kind='press', **self.scope)
                        self.pressing = cookie.event == 15 and counts
                    if on_bar or cookie.event == 16:
                        continue
                elif self.hud and active() == self.hud and window_pid(self.hud) == owner:
                    continue
                self.busy = now + .16
                if self.armed:
                    self.pause('takeover')
            finally:
                self.release(display, ref(cookie))

    def run(self):
        data = b''
        try:
            while os.getppid() == owner:
                self.inputs()
                window = active() if self.hud else None
                if window != self.foreground:
                    self.foreground = window
                    if window and window != self.hud:
                        self.previous = surface(target=window)
                self.health()
                if self.armed and (time.monotonic()-self.beat > .75 or select.select([self.armed[0]], [], [], 0)[0]):
                    self.pause('tapLost')
                if 0 not in select.select([0, self.fd], [], [], .02)[0]:
                    continue
                more = os.read(0, 8192)
                if not more:
                    break
                data += more
                while b'\n' in data:
                    line, data = data.split(b'\n', 1)
                    self.inputs()
                    self.command(json.loads(line))
                if len(data) > 8192:
                    break
        finally:
            self.stop()


if __name__ == '__main__':
    args = sys.argv[1:sys.argv.index('--pages')] if pages else sys.argv[1:]
    if args == ['--release-input']:
        state = cursor()
        sys.exit(0 if state and not state[2] & 0x1fcd else 1)
    elif args == ['--watch-surface']:
        watch()
    elif args == ['--probe-surface']:
        probe()
    elif args[0] == '--surface' and len(args) in (1, 3):
        sample = surface(*map(int, args[1:]))
        if not sample:
            sys.exit(1)
        tell(**sample)
    elif len(args) == 1 and os.path.isabs(args[0]):
        Guard().run()
    else:
        sys.exit(1)
