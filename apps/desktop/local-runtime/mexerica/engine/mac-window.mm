// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
#import <AppKit/AppKit.h>
#import <ApplicationServices/ApplicationServices.h>
#import <Carbon/Carbon.h>
#import <Security/Security.h>
#include <libproc.h>
#include <node_api.h>
#include <unistd.h>

#include "mac-window.h"

namespace {
using namespace mac_window;

bool SignedTextEdit(pid_t pid) {
  NSDictionary* query = @{(__bridge id)kSecGuestAttributePid : @(pid)};
  SecCodeRef code = nullptr;
  if (SecCodeCopyGuestWithAttributes(nullptr, (__bridge CFDictionaryRef)query,
                                    kSecCSDefaultFlags, &code) != errSecSuccess) return false;
  SecRequirementRef requirement = nullptr;
  bool valid = SecRequirementCreateWithString(
      CFSTR("anchor apple and identifier \"com.apple.TextEdit\""),
      kSecCSDefaultFlags, &requirement) == errSecSuccess &&
      SecCodeCheckValidity(code, kSecCSDefaultFlags, requirement) == errSecSuccess;
  if (requirement) CFRelease(requirement);
  CFRelease(code);
  return valid;
}

uint64_t Start(pid_t pid) {
  struct proc_bsdinfo info{};
  if (proc_pidinfo(pid, PROC_PIDTBSDINFO, 0, &info, sizeof(info)) != sizeof(info) ||
      info.pbi_pid != static_cast<uint32_t>(pid) || !info.pbi_start_tvsec) return 0;
  return info.pbi_start_tvsec * 1000000 + info.pbi_start_tvusec;
}

AXUIElementRef Element(id item) {
  if (!item || CFGetTypeID((__bridge CFTypeRef)item) != AXUIElementGetTypeID()) return nullptr;
  return (__bridge AXUIElementRef)item;
}

pid_t Owner(id item) {
  pid_t pid = 0;
  return Element(item) && AXUIElementGetPid(Element(item), &pid) == kAXErrorSuccess ? pid : 0;
}

id Attribute(id item, CFStringRef name) {
  CFTypeRef value = nullptr;
  if (!Element(item) || AXUIElementCopyAttributeValue(Element(item), name, &value) != kAXErrorSuccess)
    return nil;
  return CFBridgingRelease(value);
}

bool Flag(id item, CFStringRef name, bool expected) {
  return Attribute(item, name) == (__bridge id)(expected ? kCFBooleanTrue : kCFBooleanFalse);
}

bool Role(id item, CFStringRef role) {
  return [Attribute(item, kAXRoleAttribute) isEqual:(__bridge id)role];
}

bool NoSubrole(id field) {
  CFTypeRef value = nullptr;
  AXError error = AXUIElementCopyAttributeValue(Element(field), kAXSubroleAttribute, &value);
  if (value) CFRelease(value);
  return !value && (error == kAXErrorNoValue || error == kAXErrorAttributeUnsupported);
}

bool DocumentChildren(id window, id scroll, pid_t pid) {
  NSArray* children = Attribute(window, kAXChildrenAttribute);
  if (![children isKindOfClass:NSArray.class]) return false;
  bool found = false;
  for (id child in children) {
    if (Owner(child) != pid) return false;
    if ([child isEqual:scroll] && !found) found = true;
    else if (!Role(child, kAXButtonRole) && !Role(child, kAXStaticTextRole) &&
             !Role(child, kAXImageRole)) return false;
  }
  return found;
}

bool Geometry(id window, CFStringRef name, AXValueType type, void* result) {
  id value = Attribute(window, name);
  return value && CFGetTypeID((__bridge CFTypeRef)value) == AXValueGetTypeID() &&
         AXValueGetValue((__bridge AXValueRef)value, type, result);
}

uint32_t WindowNumber(pid_t pid, id window) {
  CGRect bounds{};
  if (!Geometry(window, kAXPositionAttribute, kAXValueTypeCGPoint, &bounds.origin) ||
      !Geometry(window, kAXSizeAttribute, kAXValueTypeCGSize, &bounds.size) ||
      CGRectIsEmpty(bounds) || CGRectIsInfinite(bounds)) return 0;
  NSArray* list = CFBridgingRelease(CGWindowListCopyWindowInfo(
      kCGWindowListOptionOnScreenOnly | kCGWindowListExcludeDesktopElements, kCGNullWindowID));
  Windows windows;
  for (NSDictionary* entry in list) {
    NSNumber* owner = entry[(__bridge id)kCGWindowOwnerPID];
    NSNumber* number = entry[(__bridge id)kCGWindowNumber];
    NSNumber* layer = entry[(__bridge id)kCGWindowLayer];
    NSNumber* alpha = entry[(__bridge id)kCGWindowAlpha];
    NSDictionary* rect = entry[(__bridge id)kCGWindowBounds];
    CGRect frame{};
    if (![owner isKindOfClass:NSNumber.class] || ![number isKindOfClass:NSNumber.class] ||
        ![layer isKindOfClass:NSNumber.class] || ![alpha isKindOfClass:NSNumber.class] ||
        ![rect isKindOfClass:NSDictionary.class] ||
        !CGRectMakeWithDictionaryRepresentation((__bridge CFDictionaryRef)rect, &frame) ||
        !windows.observe(pid, {owner.intValue, number.unsignedIntValue, layer.intValue,
                               alpha.doubleValue == 1, bool(CGRectEqualToRect(frame, bounds)),
                               bool(CGRectIntersectsRect(frame, bounds))})) return 0;
  }
  return windows.number;
}

struct Snapshot {
  Target target{};
  id window = nil;
  id field = nil;

  bool same(const Snapshot& next) const {
    return target.same(next.target, [window isEqual:next.window], [field isEqual:next.field]);
  }
};

Snapshot Inspect() {
  if (!AXIsProcessTrusted() || IsSecureEventInputEnabled()) return {};
  NSRunningApplication* front = NSWorkspace.sharedWorkspace.frontmostApplication;
  pid_t pid = front.processIdentifier;
  NSString* identifier = front.bundleIdentifier;
  if (!front.active || front.hidden || front.terminated ||
      ![identifier isEqualToString:[NSString stringWithUTF8String:bundle]]) return {};
  Process process{pid, Start(pid)};
  if (!process.allowed(getpid(), identifier.UTF8String, SignedTextEdit(pid))) return {};
  id system = CFBridgingRelease(AXUIElementCreateSystemWide());
  id app = Attribute(system, kAXFocusedApplicationAttribute);
  if (Owner(app) != pid) return {};
  id window = Attribute(app, kAXFocusedWindowAttribute);
  NSArray* windows = Attribute(app, kAXWindowsAttribute);
  id field = Attribute(system, kAXFocusedUIElementAttribute);
  if (Owner(field) != pid || Owner(window) != pid) return {};
  id scroll = Attribute(field, kAXParentAttribute);
  Boolean editable = false;
  Editor editor{
      Owner(window), Owner(field), Owner(scroll),
      [windows isKindOfClass:NSArray.class] && windows.count == 1 && [windows.firstObject isEqual:window],
      Flag(app, kAXFrontmostAttribute, true),
      Role(window, kAXWindowRole) &&
          [Attribute(window, kAXSubroleAttribute) isEqual:(__bridge id)kAXStandardWindowSubrole],
      Flag(window, kAXMainAttribute, true) &&
          [Attribute(app, kAXMainWindowAttribute) isEqual:window],
      Flag(window, kAXMinimizedAttribute, false),
      Flag(window, kAXModalAttribute, false),
      DocumentChildren(window, scroll, pid),
      Role(scroll, kAXScrollAreaRole) && [Attribute(scroll, kAXParentAttribute) isEqual:window] &&
          [Attribute(field, kAXWindowAttribute) isEqual:window] &&
          [Attribute(field, kAXTopLevelUIElementAttribute) isEqual:window],
      Role(field, kAXTextAreaRole) && Flag(field, kAXFocusedAttribute, true) &&
          [Attribute(app, kAXFocusedUIElementAttribute) isEqual:field],
      NoSubrole(field), Flag(field, kAXEnabledAttribute, true),
      AXUIElementIsAttributeSettable(Element(field), kAXValueAttribute, &editable) == kAXErrorSuccess &&
          editable,
      !IsSecureEventInputEnabled()};
  if (!editor.allowed(pid)) return {};
  uint32_t number = WindowNumber(pid, window);
  if (!number || Start(pid) != process.started || !front.active || front.terminated ||
      ![Attribute(system, kAXFocusedUIElementAttribute) isEqual:field] ||
      IsSecureEventInputEnabled()) return {};
  return {{process, number}, window, field};
}

napi_value Current(napi_env env, napi_callback_info info) {
  @autoreleasepool {
    static Snapshot previous;
    static NSString* generation;
    size_t count = 0;
    napi_value denied;
    if (napi_get_null(env, &denied) != napi_ok ||
        napi_get_cb_info(env, info, &count, nullptr, nullptr, nullptr) != napi_ok) return nullptr;
    @try {
      Snapshot first = count ? Snapshot{} : Inspect();
      Snapshot next = first.target.number ? Inspect() : Snapshot{};
      if (!first.same(next)) {
        previous = {};
        return denied;
      }
      if (!previous.same(next)) generation = NSUUID.UUID.UUIDString;
      previous = next;
      napi_value result, pid, number, identifier, token;
      if (!generation || napi_create_object(env, &result) != napi_ok ||
          napi_create_int32(env, next.target.process.pid, &pid) != napi_ok ||
          napi_create_uint32(env, next.target.number, &number) != napi_ok ||
          napi_create_string_utf8(env, bundle, NAPI_AUTO_LENGTH, &identifier) != napi_ok ||
          napi_create_string_utf8(env, generation.UTF8String, NAPI_AUTO_LENGTH, &token) != napi_ok)
        return denied;
      const napi_property_descriptor fields[] = {
          {"pid", nullptr, nullptr, nullptr, nullptr, pid, napi_enumerable, nullptr},
          {"windowId", nullptr, nullptr, nullptr, nullptr, number, napi_enumerable, nullptr},
          {"bundle", nullptr, nullptr, nullptr, nullptr, identifier, napi_enumerable, nullptr},
          {"generation", nullptr, nullptr, nullptr, nullptr, token, napi_enumerable, nullptr},
      };
      return napi_define_properties(env, result, 4, fields) == napi_ok ? result : denied;
    } @catch (NSException*) {
      previous = {};
      return denied;
    }
  }
}

napi_value Init(napi_env env, napi_value exports) {
  if (!NSThread.isMainThread) {
    napi_throw_error(env, "ERR_MAC_WINDOW_UNAVAILABLE", "Main thread required");
    return nullptr;
  }
  const napi_property_descriptor method = {
      "current", nullptr, Current, nullptr, nullptr, nullptr, napi_default, nullptr};
  return napi_define_properties(env, exports, 1, &method) == napi_ok ? exports : nullptr;
}
}

NAPI_MODULE(mac_window, Init)
