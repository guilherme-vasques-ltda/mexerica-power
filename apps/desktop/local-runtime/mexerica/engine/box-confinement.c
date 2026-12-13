#define _GNU_SOURCE
#include <errno.h>
#include <fcntl.h>
#include <linux/audit.h>
#include <linux/filter.h>
#include <linux/sched.h>
#include <linux/seccomp.h>
#include <node_api.h>
#include <stddef.h>
#include <stdlib.h>
#include <sys/prctl.h>
#include <sys/socket.h>
#include <sys/syscall.h>
#include <sys/un.h>
#include <unistd.h>

#if defined(__x86_64__)
#define BOX_AUDIT_ARCH AUDIT_ARCH_X86_64
#elif defined(__aarch64__)
#define BOX_AUDIT_ARCH AUDIT_ARCH_AARCH64
#else
#error Unsupported Box architecture
#endif

#define BOX_THREAD_FLAGS (CLONE_VM | CLONE_FS | CLONE_FILES | CLONE_SIGHAND | \
    CLONE_THREAD | CLONE_SYSVSEM | CLONE_SETTLS | CLONE_PARENT_SETTID | \
    CLONE_CHILD_CLEARTID | CLONE_CHILD_SETTID)

#define ALLOW(syscall_number) \
    BPF_JUMP(BPF_JMP | BPF_JEQ | BPF_K, syscall_number, 0, 1), \
    BPF_STMT(BPF_RET | BPF_K, SECCOMP_RET_ALLOW)

static int early_filter;

__attribute__((constructor)) static void block_uring_before_node(void) {
    if (!getenv("MEXERICA_BOX_PI_BOOTSTRAP")) return;
    struct sock_filter filter[] = {
        BPF_STMT(BPF_LD | BPF_W | BPF_ABS, offsetof(struct seccomp_data, arch)),
        BPF_JUMP(BPF_JMP | BPF_JEQ | BPF_K, BOX_AUDIT_ARCH, 1, 0),
        BPF_STMT(BPF_RET | BPF_K, SECCOMP_RET_KILL_PROCESS),
        BPF_STMT(BPF_LD | BPF_W | BPF_ABS, offsetof(struct seccomp_data, nr)),
        BPF_JUMP(BPF_JMP | BPF_JEQ | BPF_K, SYS_io_uring_setup, 0, 1),
        BPF_STMT(BPF_RET | BPF_K, SECCOMP_RET_ERRNO | ENOSYS),
        BPF_STMT(BPF_RET | BPF_K, SECCOMP_RET_ALLOW),
    };
    struct sock_fprog program = { .len = sizeof filter / sizeof *filter, .filter = filter };
    early_filter = prctl(PR_SET_NO_NEW_PRIVS, 1L, 0L, 0L, 0L) == 0 &&
                   syscall(SYS_seccomp, SECCOMP_SET_MODE_FILTER, 0, &program) == 0;
}

static napi_value checked(napi_env env, int ok) {
    napi_value value;
    if (!ok) {
        napi_throw_error(env, NULL, "Box confinement failed.");
        return NULL;
    }
    if (napi_get_boolean(env, true, &value) != napi_ok) return NULL;
    return value;
}

static napi_value protect_host(napi_env env, napi_callback_info unused) {
    (void) unused;
    return checked(env, prctl(PR_SET_DUMPABLE, 0L, 0L, 0L, 0L) == 0 &&
                        prctl(PR_GET_DUMPABLE, 0L, 0L, 0L, 0L) == 0);
}

static napi_value check_host(napi_env env, napi_callback_info unused) {
    (void) unused;
    return checked(env, prctl(PR_GET_DUMPABLE, 0L, 0L, 0L, 0L) == 0);
}

static int forbidden_fd(long result) {
    if (result >= 0) {
        close((int) result);
        return 0;
    }
    return errno == EPERM;
}

static int prove_pi(int sentinel) {
    struct sockaddr_un address = { .sun_family = AF_UNIX };
    return forbidden_fd(syscall(SYS_openat, AT_FDCWD, "/dev/null", O_RDONLY | O_CLOEXEC, 0)) &&
           forbidden_fd(syscall(SYS_socket, AF_UNIX, SOCK_STREAM | SOCK_CLOEXEC, 0)) &&
           (syscall(SYS_connect, sentinel, &address, offsetof(struct sockaddr_un, sun_path)) == -1 &&
            errno == EPERM) &&
           (syscall(SYS_ptrace, -1L, -1L, 0L, 0L) == -1 && errno == EPERM) &&
           (syscall(SYS_process_vm_readv, -1L, 0L, 0L, 0L, 0L, 0L) == -1 && errno == EPERM) &&
           forbidden_fd(syscall(SYS_pidfd_getfd, -1L, -1L, 0L)) &&
           forbidden_fd(syscall(SYS_perf_event_open, NULL, -1L, -1L, -1L, 0L));
}

static napi_value confine_pi(napi_env env, napi_callback_info unused) {
    (void) unused;
    struct sock_filter filter[] = {
        BPF_STMT(BPF_LD | BPF_W | BPF_ABS, offsetof(struct seccomp_data, arch)),
        BPF_JUMP(BPF_JMP | BPF_JEQ | BPF_K, BOX_AUDIT_ARCH, 1, 0),
        BPF_STMT(BPF_RET | BPF_K, SECCOMP_RET_KILL_PROCESS),
        BPF_STMT(BPF_LD | BPF_W | BPF_ABS, offsetof(struct seccomp_data, nr)),
        ALLOW(SYS_read), ALLOW(SYS_write), ALLOW(SYS_readv), ALLOW(SYS_writev),
        ALLOW(SYS_close), ALLOW(SYS_fcntl), ALLOW(SYS_fstat), ALLOW(SYS_newfstatat),
        ALLOW(SYS_getcwd), ALLOW(SYS_lseek),
        ALLOW(SYS_recvmsg), ALLOW(SYS_sendmsg), ALLOW(SYS_recvfrom), ALLOW(SYS_sendto),
        ALLOW(SYS_getsockname), ALLOW(SYS_getpeername), ALLOW(SYS_getsockopt),
        ALLOW(SYS_setsockopt), ALLOW(SYS_shutdown),
        ALLOW(SYS_epoll_create1), ALLOW(SYS_epoll_ctl), ALLOW(SYS_epoll_pwait),
        ALLOW(SYS_epoll_pwait2), ALLOW(SYS_eventfd2), ALLOW(SYS_pipe2),
        ALLOW(SYS_ppoll), ALLOW(SYS_pselect6),
        ALLOW(SYS_brk), ALLOW(SYS_mmap), ALLOW(SYS_mremap), ALLOW(SYS_munmap),
        ALLOW(SYS_mprotect), ALLOW(SYS_madvise),
        ALLOW(SYS_futex), ALLOW(SYS_futex_waitv), ALLOW(SYS_rseq), ALLOW(SYS_set_robust_list),
        ALLOW(SYS_clock_gettime), ALLOW(SYS_clock_nanosleep), ALLOW(SYS_gettimeofday),
        ALLOW(SYS_nanosleep), ALLOW(SYS_sched_yield), ALLOW(SYS_sched_getaffinity),
        ALLOW(SYS_sched_getparam), ALLOW(SYS_sched_getscheduler), ALLOW(SYS_getcpu),
        ALLOW(SYS_getrandom), ALLOW(SYS_getpid), ALLOW(SYS_getppid), ALLOW(SYS_gettid),
        ALLOW(SYS_getuid), ALLOW(SYS_geteuid), ALLOW(SYS_getgid), ALLOW(SYS_getegid),
        ALLOW(SYS_rt_sigaction), ALLOW(SYS_rt_sigprocmask), ALLOW(SYS_rt_sigreturn),
        ALLOW(SYS_sigaltstack), ALLOW(SYS_restart_syscall), ALLOW(SYS_getrusage),
        ALLOW(SYS_exit), ALLOW(SYS_exit_group),
#if defined(SYS_epoll_wait)
        ALLOW(SYS_epoll_wait),
#endif
#if defined(SYS_poll)
        ALLOW(SYS_poll),
#endif
        BPF_JUMP(BPF_JMP | BPF_JEQ | BPF_K, SYS_clone3, 0, 1),
        BPF_STMT(BPF_RET | BPF_K, SECCOMP_RET_ERRNO | ENOSYS),
        BPF_JUMP(BPF_JMP | BPF_JEQ | BPF_K, SYS_clone, 0, 4),
        BPF_STMT(BPF_LD | BPF_W | BPF_ABS, offsetof(struct seccomp_data, args[0])),
        BPF_JUMP(BPF_JMP | BPF_JSET | BPF_K, ~((unsigned int) BOX_THREAD_FLAGS), 2, 0),
        BPF_JUMP(BPF_JMP | BPF_JSET | BPF_K, CLONE_THREAD, 0, 1),
        BPF_STMT(BPF_RET | BPF_K, SECCOMP_RET_ALLOW),
        BPF_STMT(BPF_RET | BPF_K, SECCOMP_RET_ERRNO | EPERM),
    };
    struct sock_fprog program = { .len = sizeof filter / sizeof *filter, .filter = filter };
    if (!early_filter) return checked(env, 0);
    int sentinel = socket(AF_UNIX, SOCK_STREAM | SOCK_CLOEXEC, 0);
    if (sentinel < 0) return checked(env, 0);
    int ok = syscall(SYS_seccomp, SECCOMP_SET_MODE_FILTER, SECCOMP_FILTER_FLAG_TSYNC, &program) == 0 &&
             prove_pi(sentinel);
    close(sentinel);
    return checked(env, ok);
}

NAPI_MODULE_INIT() {
    const napi_property_descriptor methods[] = {
        { "protectHost", NULL, protect_host, NULL, NULL, NULL, napi_default, NULL },
        { "checkHost", NULL, check_host, NULL, NULL, NULL, napi_default, NULL },
        { "confinePi", NULL, confine_pi, NULL, NULL, NULL, napi_default, NULL },
    };
    if (napi_define_properties(env, exports, sizeof methods / sizeof *methods, methods) != napi_ok)
        return NULL;
    return exports;
}
