// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
#import <AppKit/AppKit.h>
#import <QuartzCore/QuartzCore.h>
#include <node_api.h>

// What AppKit itself calls for a panel that does not activate its app. No public name for it.
@interface NSWindow (MexericaPanel)
- (void)_setPreventsActivation:(BOOL)prevents;
@end

// Borderless, so it has to say that it takes the keyboard.
@interface KeyboardTaker : NSPanel
@end
@implementation KeyboardTaker
- (BOOL)canBecomeKeyWindow { return YES; }
@end

// Local monitor: only this app's events, with no global input monitoring access.
static id monitor;
static napi_threadsafe_function listener;

static void Stop(void*) {
  if (monitor) [NSEvent removeMonitor:monitor];
  monitor = nil;
  if (listener) napi_release_threadsafe_function(listener, napi_tsfn_abort);
  listener = nullptr;
}

// AppKit invokes monitors outside Node's callback scope. Enter JS through the
// Node-API queue rather than calling V8 directly from the native event loop.
static void CallJS(napi_env env, napi_value callback, void*, void* data) {
  if (!env) return;
  napi_value receiver, value, result;
  napi_get_undefined(env, &receiver);
  napi_create_string_utf8(env, static_cast<const char*>(data), NAPI_AUTO_LENGTH, &value);
  napi_call_function(env, receiver, callback, 1, &value, &result);
}

static void Publish(const char* phase) {
  if (listener) napi_call_threadsafe_function(listener, const_cast<char*>(phase), napi_tsfn_nonblocking);
}

static napi_value Start(napi_env env, napi_callback_info info) {
  Stop(nullptr);
  size_t argc = 1;
  napi_value callback;
  napi_get_cb_info(env, info, &argc, &callback, nullptr, nullptr);
  napi_valuetype type;
  if (argc != 1 || napi_typeof(env, callback, &type) != napi_ok || type != napi_function) {
    napi_throw_type_error(env, nullptr, "Expected a gesture callback");
    return nullptr;
  }
  napi_value name;
  napi_create_string_utf8(env, "SidebarGesture", NAPI_AUTO_LENGTH, &name);
  if (napi_create_threadsafe_function(env, callback, nullptr, name, 32, 1,
      nullptr, nullptr, nullptr, CallJS, &listener) != napi_ok) return nullptr;
  napi_unref_threadsafe_function(env, listener);
  monitor = [NSEvent addLocalMonitorForEventsMatchingMask:NSEventMaskScrollWheel
    handler:^NSEvent*(NSEvent* event) {
      if (event.phase & (NSEventPhaseBegan | NSEventPhaseMayBegin)) Publish("begin");
      if (event.phase & (NSEventPhaseEnded | NSEventPhaseCancelled)) Publish("end");
      // Momentum never delays release, nor starts another sidebar gesture.
      return event;
    }];
  return nullptr;
}

static napi_value Haptic(napi_env env, napi_callback_info info) {
  [[NSHapticFeedbackManager defaultPerformer]
    performFeedbackPattern:NSHapticFeedbackPatternGeneric
    performanceTime:NSHapticFeedbackPerformanceTimeNow];
  return nullptr;
}

// Counts changes without reading the content, which would ask the person for permission.
static napi_value ClipboardChangeCount(napi_env env, napi_callback_info info) {
  napi_value count;
  napi_create_int64(env, [[NSPasteboard generalPasteboard] changeCount], &count);
  return count;
}

// The window of what BrowserWindow.getNativeWindowHandle() gives.
static NSWindow* WindowOf(napi_env env, napi_callback_info info) {
  size_t argc = 1, length = 0;
  napi_value handle;
  void* data = nullptr;
  if (napi_get_cb_info(env, info, &argc, &handle, nullptr, nullptr) != napi_ok || argc != 1 ||
      napi_get_buffer_info(env, handle, &data, &length) != napi_ok || length != sizeof(void*)) {
    napi_throw_type_error(env, nullptr, "Expected a native window handle");
    return nil;
  }
  return ((__bridge NSView*)*static_cast<void**>(data)).window;
}

// False where this macOS has no such call.
static napi_value KeepOthersActive(napi_env env, napi_callback_info info) {
  NSWindow* window = WindowOf(env, info);
  napi_value kept;
  const bool can = [window respondsToSelector:@selector(_setPreventsActivation:)];
  if (can) [window _setPreventsActivation:YES];
  napi_get_boolean(env, can, &kept);
  return kept;
}

// Electron takes a window away for an instant to give the keyboard back, and a question on it counts
// as gone. One that nobody sees takes the keyboard here, and goes in its place.
static napi_value GiveKeyboardBack(napi_env env, napi_callback_info info) {
  NSWindow* window = WindowOf(env, info);
  if (!window) return nullptr;
  KeyboardTaker* other = [[KeyboardTaker alloc]
    initWithContentRect:NSMakeRect(NSMinX(window.frame), NSMinY(window.frame), 1, 1)
              styleMask:NSWindowStyleMaskBorderless | NSWindowStyleMaskNonactivatingPanel
                backing:NSBackingStoreBuffered
                  defer:NO];
  other.releasedWhenClosed = NO;
  other.animationBehavior = NSWindowAnimationBehaviorNone;
  other.alphaValue = 0;
  other.ignoresMouseEvents = YES;
  other.hidesOnDeactivate = NO;
  other.level = window.level;
  other.collectionBehavior = window.collectionBehavior;
  if ([other respondsToSelector:@selector(_setPreventsActivation:)]) [other _setPreventsActivation:YES];
  [other makeKeyAndOrderFront:nil];
  [other orderOut:nil];
  return nullptr;
}

// macOS fades and zooms a panel each time it comes or goes, and this app has to draw every step
// while it starts a session. This one is drawn by the window server alone.
static napi_value SlideIn(napi_env env, napi_callback_info info) {
  NSWindow* window = WindowOf(env, info);
  if (!window) return nullptr;
  window.animationBehavior = NSWindowAnimationBehaviorNone;
  if (window.visible || NSWorkspace.sharedWorkspace.accessibilityDisplayShouldReduceMotion) return nullptr;
  CABasicAnimation* fade = [CABasicAnimation animationWithKeyPath:@"opacity"];
  fade.fromValue = @0;
  CABasicAnimation* slide = [CABasicAnimation animationWithKeyPath:@"transform.translation.y"];
  slide.fromValue = @6;
  CAAnimationGroup* both = [CAAnimationGroup animation];
  both.animations = @[fade, slide];
  both.duration = 0.2;
  both.timingFunction = [CAMediaTimingFunction functionWithControlPoints:0.16 :1 :0.3 :1];
  [window.contentView.layer addAnimation:both forKey:@"slide-in"];
  return nullptr;
}

static napi_value IsFrontmostApp(napi_env env, napi_callback_info) {
  napi_value result;
  const pid_t current = NSRunningApplication.currentApplication.processIdentifier;
  const pid_t front = NSWorkspace.sharedWorkspace.frontmostApplication.processIdentifier;
  napi_get_boolean(env, current > 0 && current == front, &result);
  return result;
}

static napi_value Init(napi_env env, napi_value exports) {
  napi_property_descriptor methods[] = {
    {"start", nullptr, Start, nullptr, nullptr, nullptr, napi_default, nullptr},
    {"haptic", nullptr, Haptic, nullptr, nullptr, nullptr, napi_default, nullptr},
    {"clipboardChangeCount", nullptr, ClipboardChangeCount, nullptr, nullptr, nullptr,
      napi_default, nullptr},
    {"keepOthersActive", nullptr, KeepOthersActive, nullptr, nullptr, nullptr, napi_default, nullptr},
    {"giveKeyboardBack", nullptr, GiveKeyboardBack, nullptr, nullptr, nullptr, napi_default, nullptr},
    {"slideIn", nullptr, SlideIn, nullptr, nullptr, nullptr, napi_default, nullptr},
    {"isFrontmostApp", nullptr, IsFrontmostApp, nullptr, nullptr, nullptr, napi_default, nullptr},
  };
  napi_define_properties(env, exports, sizeof(methods) / sizeof(methods[0]), methods);
  napi_add_env_cleanup_hook(env, Stop, nullptr);
  return exports;
}
NAPI_MODULE(NODE_GYP_MODULE_NAME, Init)
