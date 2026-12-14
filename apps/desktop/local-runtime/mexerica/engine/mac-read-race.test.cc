// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

#include <dirent.h>
#include <fcntl.h>
#include <unistd.h>

#include <cstdio>
#include <cstring>

namespace {

int read_parent = -1;
int read_target = -1;

int race_openat(int parent, const char* name, int flags) {
  if (std::strcmp(name, "race-open") == 0) {
    if (renameat(parent, name, parent, "renamed") != 0 ||
        renameat(parent, "replacement", parent, name) != 0) return -1;
  }
  const int fd = openat(parent, name, flags);
  if (std::strcmp(name, "race-read") == 0) {
    read_parent = parent;
    read_target = fd;
  }
  return fd;
}

ssize_t race_read(int fd, void* bytes, size_t size) {
  const auto count = read(fd, bytes, size);
  if (count > 0 && fd == read_target) {
    read_target = -1;
    const int write_fd = openat(read_parent, "race-read", O_WRONLY | O_NOFOLLOW);
    if (write_fd < 0) return -1;
    const auto wrote = pwrite(write_fd, "X", 1, 0);
    close(write_fd);
    if (wrote != 1) return -1;
  }
  return count;
}

dirent* race_readdir(DIR* directory) {
  auto* entry = readdir(directory);
  if (entry && std::strcmp(entry->d_name, "race-list") == 0 &&
      renameat(dirfd(directory), "../listed", dirfd(directory), "../renamed") != 0) return nullptr;
  return entry;
}

}

#define MAC_READ_OPENAT race_openat
#define MAC_READ_READ race_read
#define MAC_READ_READDIR race_readdir
#include "mac-read.cc"
