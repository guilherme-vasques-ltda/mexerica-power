#define _GNU_SOURCE
#include <dlfcn.h>
#include <errno.h>
#include <stdlib.h>
#include <string.h>
#include <sys/syscall.h>
#include <unistd.h>

int renameat2(int from_fd, const char *from, int to_fd, const char *to,
              unsigned int flags) {
  if (from_fd == 4 && to_fd == 4) {
    const char *probe = getenv("MUTATION_TEST_PROBE");
    char event = 'r', reply;
    if (probe) {
      void *handle = dlopen(probe, RTLD_NOW | RTLD_LOCAL);
      const char *error = dlerror();
      event = !handle && error && strstr(error, "failed to map segment") ? 's' : 'u';
      if (handle) dlclose(handle);
    }
    if (write(6, &event, 1) != 1 || read(7, &reply, 1) != 1 || reply != 'r') {
      errno = EINVAL;
      return -1;
    }
  }
  return syscall(SYS_renameat2, from_fd, from, to_fd, to, flags);
}
