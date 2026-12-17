#include <errno.h>
#include <fcntl.h>
#include <limits.h>
#include <poll.h>
#include <signal.h>
#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/resource.h>
#include <sys/stat.h>
#include <sys/wait.h>
#include <time.h>
#include <unistd.h>

#ifdef __APPLE__
#include <sys/mount.h>
#endif

#ifndef MAC_COMMAND_GIT
#error A fixed Git executable is required
#endif

enum { TIMEOUT = 124, UNAVAILABLE = 125, REFUSED = 126 };

static volatile sig_atomic_t stopping;

static void stop(int signo) {
    (void)signo;
    stopping = 1;
}

static const char profile[] =
    "(version 1)"
    "(deny default)"
    "(import \"system.sb\")"
    "(deny process-exec)"
    "(allow process-exec (literal \"/bin/bash\") (literal (param \"GIT\")))"
    "(allow file-read-metadata)"
    "(allow file-read* (literal \"/bin/bash\") (literal \"/dev/null\")"
    " (literal (param \"GIT\")) (subpath (param \"ROOT\")) (subpath (param \"HOME\"))"
    " (subpath \"/usr/lib\") (subpath \"/System/Library\"))"
    "(allow file-map-executable (literal \"/bin/bash\") (literal (param \"GIT\"))"
    " (subpath \"/usr/lib\") (subpath \"/System/Library\"))"
    "(allow file-write* (subpath (param \"DOTGIT\")) (subpath (param \"HOME\")))"
    "(allow sysctl-read (sysctl-name \"hw.ncpu\") (sysctl-name \"hw.activecpu\")"
    " (sysctl-name \"hw.logicalcpu\") (sysctl-name \"kern.osrelease\"))"
    "(deny process-fork)"
    "(deny network*)"
    "(deny mach-lookup)";

static bool same_path(int fd, const char *path) {
    char actual[PATH_MAX];
    return fcntl(fd, F_GETPATH, actual) == 0 && strcmp(path, actual) == 0;
}

static int open_directory(const char *path) {
    int flags = O_RDONLY | O_DIRECTORY | O_CLOEXEC | O_NOFOLLOW;
    char components[PATH_MAX];
    size_t length = strlen(path);
    if (path[0] != '/' || length >= sizeof(components)) return -1;
    memcpy(components, path + 1, length);
    char *next = components, *part;
    int fd = open("/", flags);
    while (fd >= 0 && (part = strsep(&next, "/")) != NULL) {
        int entry = -1;
        if (*part && strcmp(part, ".") != 0 && strcmp(part, "..") != 0)
            entry = openat(fd, part, flags);
        close(fd);
        fd = entry;
    }
    if (fd >= 0 && !same_path(fd, path)) {
        close(fd);
        return -1;
    }
    return fd;
}

static bool private_directory(const struct stat *st) {
    return S_ISDIR(st->st_mode) && st->st_uid == getuid() && !(st->st_mode & 0022);
}

static bool lab_root(const char *path) {
#ifdef __APPLE__
    if (strncmp(path, "/private/tmp/", sizeof("/private/tmp/") - 1) == 0) return true;
    char temp[PATH_MAX], real[PATH_MAX];
    size_t size = confstr(_CS_DARWIN_USER_TEMP_DIR, temp, sizeof(temp));
    if (!size || size > sizeof(temp) || !realpath(temp, real)) return false;
    size_t length = strlen(real);
    return strncmp(path, real, length) == 0 && path[length] == '/';
#else
    (void)path;
    return false;
#endif
}

static bool matching_identity(int fd, const char *dev, const char *ino) {
    struct stat st;
    char device[32], inode[32];
#ifdef __APPLE__
    struct statfs volume;
    if (fstatfs(fd, &volume) != 0 || !(volume.f_flags & MNT_LOCAL)) return false;
#endif
    if (fstat(fd, &st) != 0 || !private_directory(&st)) return false;
    dev_t root_dev = st.st_dev;
    snprintf(device, sizeof(device), "%ju", (uintmax_t)st.st_dev);
    snprintf(inode, sizeof(inode), "%ju", (uintmax_t)st.st_ino);
    if (strcmp(device, dev) != 0 || strcmp(inode, ino) != 0) return false;
    if (fstatat(fd, ".git", &st, AT_SYMLINK_NOFOLLOW) == 0)
        return private_directory(&st) && st.st_dev == root_dev;
    return errno == ENOENT;
}

static int64_t millis(void) {
    struct timespec ts;
    if (clock_gettime(CLOCK_MONOTONIC, &ts) != 0) return -1;
    return (int64_t)ts.tv_sec * 1000 + ts.tv_nsec / 1000000;
}

static int supervise(pid_t worker, int64_t deadline) {
    struct pollfd control = {.fd = STDIN_FILENO, .events = POLLIN};
    int status, reason = UNAVAILABLE;
    for (;;) {
        pid_t reaped = waitpid(worker, &status, WNOHANG);
        if (reaped == worker) return WIFEXITED(status) ? WEXITSTATUS(status) : UNAVAILABLE;
        if (reaped < 0 && errno != EINTR) return UNAVAILABLE;
        if (stopping) break;
        int64_t now = millis();
        if (now < 0) break;
        if (now >= deadline) {
            reason = TIMEOUT;
            break;
        }
        int wait = deadline - now < 20 ? (int)(deadline - now) : 20;
        int event = poll(&control, 1, wait);
        if (event > 0 || (event < 0 && errno != EINTR)) break;
    }
    if (kill(worker, SIGKILL) != 0 && errno != ESRCH) return UNAVAILABLE;
    while (waitpid(worker, &status, 0) < 0 && errno == EINTR) {}
    return reason;
}

static void execute(int root, char **argv, int argc, long duration) {
    char *root_path = argv[1], *home = argv[4];
    char root_rule[PATH_MAX + 16], git_rule[PATH_MAX + 16], home_rule[PATH_MAX + 16];
    char home_env[PATH_MAX + 16];
    if (strlen(home) >= PATH_MAX) _exit(REFUSED);
    if (fchdir(root) != 0 || !same_path(root, root_path) || !matching_identity(root, argv[2], argv[3]))
        _exit(REFUSED);
    close(root);
    const struct rlimit zero = {.rlim_cur = 0, .rlim_max = 0};
    const struct rlimit file = {.rlim_cur = 64 * 1024 * 1024, .rlim_max = 64 * 1024 * 1024};
    if (setsid() < 0 || setrlimit(RLIMIT_NPROC, &zero) != 0 ||
        setrlimit(RLIMIT_CORE, &zero) != 0 || setrlimit(RLIMIT_FSIZE, &file) != 0) _exit(UNAVAILABLE);
    if (signal(SIGALRM, SIG_DFL) == SIG_ERR) _exit(UNAVAILABLE);
    alarm((unsigned)(duration / 1000) + 2);
    int null = open("/dev/null", O_RDONLY | O_NOFOLLOW);
    if (null < 0 || dup2(null, STDIN_FILENO) < 0) _exit(UNAVAILABLE);
    if (null != STDIN_FILENO) close(null);
    for (int fd = getdtablesize() - 1; fd >= 4; --fd) close(fd);

    snprintf(root_rule, sizeof(root_rule), "ROOT=%s", root_path);
    snprintf(git_rule, sizeof(git_rule), "DOTGIT=%s/.git", root_path);
    snprintf(home_rule, sizeof(home_rule), "HOME=%s", home);
    snprintf(home_env, sizeof(home_env), "HOME=%s", home);

    char *env[] = {
        "PATH=/usr/bin:/bin", home_env, "LANG=C", "TERM=dumb",
        "GIT_CONFIG_NOSYSTEM=1", "GIT_CONFIG_GLOBAL=/dev/null", "GIT_TERMINAL_PROMPT=0",
        "GIT_ALLOW_PROTOCOL=", "GIT_DIR=.git", "GIT_WORK_TREE=.", NULL,
    };
    char *cmd[544] = {
        "/usr/bin/sandbox-exec", "-p", (char *)profile,
        "-D", root_rule, "-D", git_rule, "-D", home_rule, "-D", "GIT=" MAC_COMMAND_GIT,
        "/bin/bash", "--noprofile", "--norc", "-c",
        "builtin printf R >&3 || exit 125; exec 3>&-; shopt -s execfail; exec \"$@\"; exit 125",
        "mac-command", MAC_COMMAND_GIT, "--no-pager", "--literal-pathspecs",
        "-c", "core.hooksPath=/dev/null", "-c", "core.fsmonitor=false",
        "-c", "credential.helper=", "-c", "core.attributesFile=/dev/null",
        "-c", "init.defaultBranch=main",
    };
    size_t index = 0;
    while (cmd[index]) ++index;
    for (int i = 6; i < argc; ++i) cmd[index++] = argv[i];
    execve(cmd[0], cmd, env);
    _exit(UNAVAILABLE);
}

int main(int argc, char **argv) {
    if (argc < 7 || argc > 512 || getuid() == 0 || getuid() != geteuid() || getgid() != getegid())
        return UNAVAILABLE;
    if (signal(SIGTERM, stop) == SIG_ERR || signal(SIGINT, stop) == SIG_ERR ||
        signal(SIGHUP, stop) == SIG_ERR || signal(SIGCHLD, SIG_DFL) == SIG_ERR) return UNAVAILABLE;
    umask(077);
    char *end;
    long duration = strtol(argv[5], &end, 10);
    int64_t now = millis();
    if (*end || duration < 1 || duration > 120000 || now < 0) return UNAVAILABLE;
    if (!lab_root(argv[1])) return REFUSED;
    int root = open_directory(argv[1]);
    if (root < 0 || !matching_identity(root, argv[2], argv[3])) return REFUSED;
    int home = open_directory(argv[4]);
    struct stat st;
    if (home < 0 || fstat(home, &st) != 0 || !private_directory(&st) || (st.st_mode & 0077))
        return UNAVAILABLE;
    close(home);
    struct pollfd control = {.fd = STDIN_FILENO, .events = POLLIN};
    if (stopping || poll(&control, 1, 0) != 0) return UNAVAILABLE;
    pid_t worker = fork();
    if (worker < 0) return UNAVAILABLE;
    if (worker == 0) execute(root, argv, argc, duration);
    close(root);
    close(STDOUT_FILENO);
    close(STDERR_FILENO);
    close(3);
    return supervise(worker, now + duration);
}
