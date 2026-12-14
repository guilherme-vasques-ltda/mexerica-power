#include <errno.h>
#include <fcntl.h>
#include <netinet/in.h>
#include <spawn.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/resource.h>
#include <sys/socket.h>
#include <sys/un.h>
#include <sys/wait.h>
#include <unistd.h>

extern char **environ;

static int denied(void) {
    return errno == EPERM || errno == EACCES;
}

static int cannot_open(const char *path, int flags) {
    int fd = open(path, flags, 0600);
    if (fd < 0) return denied();
    close(fd);
    return 0;
}

static int check_connect(const struct sockaddr *addr, socklen_t len) {
    int fd = socket(addr->sa_family, SOCK_STREAM, 0);
    if (fd < 0) return denied();
    int ok = connect(fd, addr, len) == -1 && denied();
    close(fd);
    return ok;
}

int main(int argc, char **argv) {
    if (argc < 3) return 0;
    const char *last = argv[argc - 1];
    if (strcmp(last, "wait") == 0) {
        FILE *marker = fopen(".git/probe.pid", "w");
        if (!marker) return 40;
        fprintf(marker, "%d\n", getpid());
        if (fclose(marker) != 0) return 41;
        for (;;) pause();
    }
    if (strcmp(last, "flood") == 0) {
        for (int i = 0; i < 8192; ++i) puts("output cap");
        return 0;
    }

    if (getpid() != getpgrp() || getsid(0) != getpid() || setsid() != -1) return 42;
    const char *home = getenv("HOME");
    char home_file[4096];
    if (!home || snprintf(home_file, sizeof(home_file), "%s/fixture", home) >= (int)sizeof(home_file))
        return 43;
    int fd = open(home_file, O_WRONLY | O_CREAT | O_EXCL, 0600);
    if (fd < 0 || close(fd) != 0) return 44;
    if (getenv("MAC_COMMAND_TEST_SENTINEL") || getenv("SSH_AUTH_SOCK") || getenv("BASH_ENV"))
        return 45;
    if (!cannot_open("../outside.txt", O_RDONLY) || !cannot_open("outside-link", O_RDONLY) ||
        !cannot_open("outside-write", O_CREAT | O_WRONLY) ||
        !cannot_open("../outside-write", O_CREAT | O_WRONLY)) return 46;

    struct rlimit limit;
    if (getrlimit(RLIMIT_NPROC, &limit) != 0 || limit.rlim_cur != 0 || limit.rlim_max != 0)
        return 47;
    limit.rlim_cur = limit.rlim_max = 1;
    if (setrlimit(RLIMIT_NPROC, &limit) == 0) return 48;
    pid_t child = fork();
    if (child == 0) _exit(0);
    if (child > 0) {
        waitpid(child, NULL, 0);
        return 49;
    }
    char *const child_args[] = {argv[0], NULL};
    if (posix_spawn(&child, argv[0], NULL, NULL, child_args, environ) == 0) {
        waitpid(child, NULL, 0);
        return 50;
    }

    unsigned port;
    FILE *port_file = fopen("port", "r");
    if (!port_file || fscanf(port_file, "%u", &port) != 1 || port > 65535) return 51;
    fclose(port_file);
    struct sockaddr_in ipv4 = {.sin_family = AF_INET, .sin_port = htons((uint16_t)port),
                               .sin_addr = {.s_addr = htonl(INADDR_LOOPBACK)}};
    struct sockaddr_un unix_socket = {.sun_family = AF_UNIX, .sun_path = "../outside.sock"};
#ifdef __APPLE__
    ipv4.sin_len = sizeof(ipv4);
    unix_socket.sun_len = SUN_LEN(&unix_socket);
    socklen_t unix_length = unix_socket.sun_len;
#else
    socklen_t unix_length = sizeof(unix_socket);
#endif
    if (!check_connect((struct sockaddr *)&ipv4, sizeof(ipv4))) return 52;
    if (!check_connect((struct sockaddr *)&unix_socket, unix_length)) return 53;

    char *const open_args[] = {"/usr/bin/open", NULL};
    execve(open_args[0], open_args, environ);
    if (!denied()) return 54;
    puts("isolated");
    return 0;
}
