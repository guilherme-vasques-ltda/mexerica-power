// Throwaway proof: presses Escape through the HID system, as a keyboard does.
#include <IOKit/IOKitLib.h>
#include <IOKit/hidsystem/IOHIDLib.h>
#include <IOKit/hidsystem/IOHIDParameter.h>
#include <IOKit/hidsystem/ev_keymap.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/time.h>
#include <unistd.h>
int main(int argc, char **argv) {
  int vezes = argc > 1 ? atoi(argv[1]) : 2;
  io_service_t s = IOServiceGetMatchingService(kIOMainPortDefault, IOServiceMatching(kIOHIDSystemClass));
  io_connect_t c = 0;
  kern_return_t r = IOServiceOpen(s, mach_task_self(), kIOHIDParamConnectType, &c);
  if (r) { fprintf(stderr, "open %x\n", r); return 3; }
  struct timeval agora;
  for (int i = 0; i < vezes; i++) {
    for (int baixo = 1; baixo >= 0; baixo--) {
      NXEventData d;
      IOGPoint p = {0, 0};
      memset(&d, 0, sizeof d);
      d.key.keyCode = 53;
      d.key.charCode = 27;
      if (baixo) gettimeofday(&agora, NULL);
      r = IOHIDPostEvent(c, baixo ? NX_KEYDOWN : NX_KEYUP, p, &d, kNXEventDataVersion, 0, 0);
      if (r) { fprintf(stderr, "post %x\n", r); return 4; }
      usleep(20000);
    }
    usleep(100000);
  }
  printf("%.3f\n", agora.tv_sec * 1000.0 + agora.tv_usec / 1000.0);
  return 0;
}
