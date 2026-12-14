// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
#include "mac-window.h"

#include <cassert>
#include <initializer_list>

using namespace mac_window;

int main() {
  constexpr Process process{42, 100};
  assert(process.allowed(1, bundle, true));
  assert(!process.allowed(42, bundle, true));
  assert(!process.allowed(1, bundle, false));
  assert(!(Process{0, 100}.allowed(1, bundle, true)));
  assert(!(Process{42, 0}.allowed(1, bundle, true)));
  for (auto other : {"", "computer.mexerica.desktop", "computer.mexerica.desktop.pilot",
                     "com.apple.Passwords", "com.apple.systempreferences", "com.apple.TextEdit.extra"})
    assert(!process.allowed(1, other, true));

  constexpr Surface doc{42, 7, 0, true, true, true};
  Windows windows;
  assert(!windows.number);
  assert(windows.observe(42, {2, 4, 20, true, false, false}));
  assert(windows.observe(42, doc));
  assert(windows.number == 7);
  assert(windows.observe(42, {2, 3, 0, true, true, true}));
  assert(!windows.observe(42, doc));
  assert(!windows.observe(42, {42, 8, 1, true, false, false}));
  assert(!Windows{}.observe(42, {2, 4, 20, true, false, true}));
  assert(!Windows{}.observe(42, {2, 4, 0, true, true, true}));
  assert(!Windows{}.observe(42, {42, 0, 0, true, true, true}));
  assert(!Windows{}.observe(42, {42, 7, 1, true, true, true}));
  assert(!Windows{}.observe(42, {42, 7, 0, false, true, true}));
  assert(!Windows{}.observe(42, {42, 7, 0, true, false, true}));

  constexpr Editor docArea{42, 42, 42, true, true, true, true, true, true,
                           true, true, true, true, true, true, true};
  assert(docArea.allowed(42));
  for (auto gate : {&Editor::onlyWindow, &Editor::frontmost, &Editor::standardWindow,
                    &Editor::mainAndFocused, &Editor::notMinimized, &Editor::notModal,
                    &Editor::noPanelsOrSheets, &Editor::directDocumentArea,
                    &Editor::focusedTextArea, &Editor::noFieldSubrole, &Editor::enabled,
                    &Editor::editable, &Editor::secureInputOff}) {
    Editor rejected = docArea;
    rejected.*gate = false;
    assert(!rejected.allowed(42));
  }
  for (auto owner : {&Editor::windowPid, &Editor::fieldPid, &Editor::scrollPid}) {
    Editor rejected = docArea;
    rejected.*owner = 43;
    assert(!rejected.allowed(42));
  }

  constexpr Target original{process, 7};
  assert(original.same(original, true, true));
  assert(!original.same({{43, 100}, 7}, true, true));
  assert(!original.same({{42, 101}, 7}, true, true));
  assert(!original.same({process, 8}, true, true));
  assert(!original.same(original, false, true));
  assert(!original.same(original, true, false));
  assert(!Target{}.same({}, true, true));
}
