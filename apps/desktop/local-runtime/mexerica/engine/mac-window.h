// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
#pragma once

#include <cstdint>
#include <string_view>

namespace mac_window {

constexpr char bundle[] = "com.apple.TextEdit";

struct Process {
  int pid;
  uint64_t started;
  bool allowed(int self, std::string_view identifier, bool appleTextEdit) const {
    return pid > 0 && pid != self && started && identifier == bundle && appleTextEdit;
  }
};

struct Surface {
  int owner;
  uint32_t number;
  int layer;
  bool opaque;
  bool sameBounds;
  bool overlaps;
};

struct Windows {
  uint32_t number = 0;

  bool observe(int pid, Surface item) {
    if (!item.number || item.owner <= 0) return false;
    if (item.owner != pid) return number || (item.layer > 0 && !item.overlaps);
    if (number || item.layer != 0 || !item.opaque || !item.sameBounds) return false;
    number = item.number;
    return true;
  }
};

struct Editor {
  int windowPid;
  int fieldPid;
  int scrollPid;
  bool onlyWindow;
  bool frontmost;
  bool standardWindow;
  bool mainAndFocused;
  bool notMinimized;
  bool notModal;
  bool noPanelsOrSheets;
  bool directDocumentArea;
  bool focusedTextArea;
  bool noFieldSubrole;
  bool enabled;
  bool editable;
  bool secureInputOff;

  bool allowed(int pid) const {
    return pid > 0 && windowPid == pid && fieldPid == pid && scrollPid == pid &&
           onlyWindow && frontmost && standardWindow && mainAndFocused && notMinimized &&
           notModal && noPanelsOrSheets && directDocumentArea && focusedTextArea &&
           noFieldSubrole && enabled && editable && secureInputOff;
  }
};

struct Target {
  Process process;
  uint32_t number;

  bool same(const Target& next, bool sameWindow, bool sameField) const {
    return process.pid > 0 && process.pid == next.process.pid && process.started &&
           process.started == next.process.started && number && number == next.number &&
           sameWindow && sameField;
  }
};

}
