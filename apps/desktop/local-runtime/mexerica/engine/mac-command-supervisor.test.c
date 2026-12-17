#include <fcntl.h>

#ifndef __APPLE__
#define F_GETPATH (-1)
#endif
#define MAC_COMMAND_GIT "/unused"
#define main mac_command_main
#include "mac-command.c"
#undef main

#include <assert.h>

static void check(bool cancel, bool complete, int expected) {
    int control[2], started[2];
    assert(pipe(control) == 0 && pipe(started) == 0);
    assert(dup2(control[0], STDIN_FILENO) == STDIN_FILENO);
    close(control[0]);
    pid_t worker = fork();
    assert(worker >= 0);
    if (worker == 0) {
        close(control[1]);
        close(started[0]);
        if (setsid() == -1 || write(started[1], "R", 1) != 1) _exit(5);
        if (complete) _exit(7);
        for (;;) pause();
    }
    close(started[1]);
    char ready;
    assert(read(started[0], &ready, 1) == 1 && ready == 'R');
    close(started[0]);
    if (cancel) close(control[1]);
    assert(supervise(worker, millis() + 100) == expected);
    assert(kill(worker, 0) == -1 && errno == ESRCH);
    if (!cancel) close(control[1]);
}

int main(void) {
    check(false, true, 7);
    check(true, false, UNAVAILABLE);
    check(false, false, TIMEOUT);
    puts("supervisor: completion, closed control and deadline reaped the session leader");
    return 0;
}
