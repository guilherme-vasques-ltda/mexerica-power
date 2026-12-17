#define _GNU_SOURCE
#include <errno.h>
#include <fcntl.h>
#include <linux/audit.h>
#include <linux/filter.h>
#include <linux/openat2.h>
#include <linux/seccomp.h>
#include <node_api.h>
#include <stddef.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>
#include <sys/mman.h>
#include <sys/prctl.h>
#include <sys/stat.h>
#include <sys/syscall.h>
#include <unistd.h>

enum { parent_fd = 4, max_bytes = 32768 };

static napi_value refuse(napi_env env) {
  napi_throw_error(env, NULL, "WORKSPACE_MUTATION_REFUSED");
  return NULL;
}

static int name(napi_env env, napi_value value, char buf[256]) {
  size_t length, copied;
  return napi_get_value_string_utf8(env, value, NULL, 0, &length) == napi_ok &&
         length > 0 && length < 256 &&
         napi_get_value_string_utf8(env, value, buf, 256, &copied) == napi_ok &&
         copied == length && strlen(buf) == length && !strchr(buf, '/') &&
         strcmp(buf, ".") && strcmp(buf, "..");
}

static napi_value pin(napi_env env, napi_callback_info info) {
  napi_value args[2], result;
  size_t argc = 2;
  char entry[256], proc[64];
  struct stat st;
  bool readable;
  struct open_how how = {
      .flags = O_PATH | O_NOFOLLOW | O_CLOEXEC,
      .resolve = RESOLVE_NO_XDEV | RESOLVE_NO_SYMLINKS,
  };

  if (napi_get_cb_info(env, info, &argc, args, NULL, NULL) != napi_ok ||
      argc != 2 || !name(env, args[0], entry) ||
      napi_get_value_bool(env, args[1], &readable) != napi_ok)
    return refuse(env);
  int pinned = syscall(SYS_openat2, parent_fd, entry, &how, sizeof(how));
  if (pinned < 0) return refuse(env);
  int fd = -1;
  if (fstat(pinned, &st) == 0 && S_ISREG(st.st_mode) && st.st_nlink == 1 &&
      !(st.st_mode & 07000) && st.st_size >= 0 && st.st_size <= max_bytes) {
    if (readable) {
      snprintf(proc, sizeof(proc), "/proc/self/fd/%d", pinned);
      fd = open(proc, O_RDONLY | O_NONBLOCK | O_CLOEXEC);
    } else {
      fd = pinned;
    }
  }
  if (fd != pinned) close(pinned);
  if (fd < 0) return refuse(env);
  if (napi_create_int32(env, fd, &result) != napi_ok) {
    close(fd);
    return refuse(env);
  }
  return result;
}

static napi_value move(napi_env env, napi_callback_info info) {
  napi_value args[3], result;
  size_t argc = 3;
  char from[256], to[256];
  bool exchange;

  if (napi_get_cb_info(env, info, &argc, args, NULL, NULL) != napi_ok ||
      argc != 3 || !name(env, args[0], from) || !name(env, args[1], to) ||
      napi_get_value_bool(env, args[2], &exchange) != napi_ok ||
      napi_get_undefined(env, &result) != napi_ok ||
      renameat2(parent_fd, from, parent_fd, to,
                exchange ? RENAME_EXCHANGE : RENAME_NOREPLACE) != 0)
    return refuse(env);
  return result;
}

static int64_t ns(struct timespec time) {
  return (int64_t)time.tv_sec * INT64_C(1000000000) + time.tv_nsec;
}

static napi_value discard(napi_env env, napi_callback_info info) {
  napi_value args[3], result;
  size_t argc = 3;
  char entry[256];
  int32_t fd;
  int64_t ctime;
  bool lossless;
  struct stat pinned, listed;

  if (napi_get_cb_info(env, info, &argc, args, NULL, NULL) != napi_ok ||
      argc != 3 || !name(env, args[0], entry) ||
      napi_get_value_int32(env, args[1], &fd) != napi_ok ||
      napi_get_value_bigint_int64(env, args[2], &ctime, &lossless) != napi_ok ||
      !lossless || napi_get_undefined(env, &result) != napi_ok ||
      fstat(fd, &pinned) != 0 || !S_ISREG(pinned.st_mode) ||
      pinned.st_nlink != 1 || ns(pinned.st_ctim) != ctime ||
      fstatat(parent_fd, entry, &listed, AT_SYMLINK_NOFOLLOW) != 0 ||
      listed.st_dev != pinned.st_dev || listed.st_ino != pinned.st_ino ||
      listed.st_mode != pinned.st_mode || listed.st_nlink != pinned.st_nlink ||
      listed.st_size != pinned.st_size || ns(listed.st_ctim) != ctime ||
      listed.st_mtim.tv_sec != pinned.st_mtim.tv_sec ||
      listed.st_mtim.tv_nsec != pinned.st_mtim.tv_nsec ||
      unlinkat(parent_fd, entry, 0) != 0)
    return refuse(env);
  return result;
}

static napi_value seal(napi_env env, napi_callback_info info) {
  (void)info;
  napi_value result;
  struct sock_filter rules[] = {
      BPF_STMT(BPF_LD | BPF_W | BPF_ABS, offsetof(struct seccomp_data, arch)),
      BPF_JUMP(BPF_JMP | BPF_JEQ | BPF_K, AUDIT_ARCH_X86_64, 1, 0),
      BPF_STMT(BPF_RET | BPF_K, SECCOMP_RET_KILL_PROCESS),
      BPF_STMT(BPF_LD | BPF_W | BPF_ABS, offsetof(struct seccomp_data, nr)),
      BPF_JUMP(BPF_JMP | BPF_JSET | BPF_K, 0x40000000, 5, 0),
      BPF_JUMP(BPF_JMP | BPF_JEQ | BPF_K, SYS_mmap, 2, 0),
      BPF_JUMP(BPF_JMP | BPF_JEQ | BPF_K, SYS_mprotect, 1, 0),
      BPF_JUMP(BPF_JMP | BPF_JEQ | BPF_K, SYS_pkey_mprotect, 0, 3),
      BPF_STMT(BPF_LD | BPF_W | BPF_ABS, offsetof(struct seccomp_data, args[2])),
      BPF_JUMP(BPF_JMP | BPF_JSET | BPF_K, PROT_EXEC, 0, 1),
      BPF_STMT(BPF_RET | BPF_K, SECCOMP_RET_ERRNO | EPERM),
      BPF_STMT(BPF_RET | BPF_K, SECCOMP_RET_ALLOW),
  };
  struct sock_fprog filter = {
      .len = sizeof(rules) / sizeof(rules[0]),
      .filter = rules,
  };
  if (prctl(PR_SET_NO_NEW_PRIVS, 1, 0, 0, 0) != 0 ||
      syscall(SYS_seccomp, SECCOMP_SET_MODE_FILTER, SECCOMP_FILTER_FLAG_TSYNC, &filter) != 0 ||
      napi_get_undefined(env, &result) != napi_ok)
    return refuse(env);
  return result;
}

NAPI_MODULE_INIT() {
  const napi_property_descriptor properties[] = {
      {"pin", NULL, pin, NULL, NULL, NULL, napi_default, NULL},
      {"move", NULL, move, NULL, NULL, NULL, napi_default, NULL},
      {"discard", NULL, discard, NULL, NULL, NULL, napi_default, NULL},
      {"seal", NULL, seal, NULL, NULL, NULL, napi_default, NULL},
  };
  if (napi_define_properties(env, exports, sizeof(properties) / sizeof(properties[0]),
                             properties) != napi_ok)
    return refuse(env);
  return exports;
}
