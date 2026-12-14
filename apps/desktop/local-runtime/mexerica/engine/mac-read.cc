// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

#include <node_api.h>

#include <dirent.h>
#include <fcntl.h>
#include <sys/stat.h>
#include <unistd.h>

#if defined(__APPLE__)
#include <CoreFoundation/CoreFoundation.h>
#include <sys/mount.h>
#include <sys/param.h>
#elif defined(__linux__) && defined(MAC_READ_LINUX_TEST)
#include <linux/stat.h>
#else
#error mac-read is only built for macOS (or explicitly for Linux tests)
#endif

#include <cerrno>
#include <cmath>
#include <cstdint>
#include <cstring>
#include <memory>
#include <string>
#include <string_view>
#include <utility>
#include <vector>

#ifndef MAC_READ_OPENAT
#define MAC_READ_OPENAT openat
#define MAC_READ_READ read
#define MAC_READ_READDIR readdir
#endif

namespace {

constexpr size_t max_path = 1024;
constexpr size_t max_name = 255;
constexpr size_t max_parts = 20;
constexpr size_t max_bytes = 1024 * 1024;
constexpr size_t max_entries = 2048;
constexpr int open_flags = O_RDONLY | O_CLOEXEC | O_NOFOLLOW | O_NONBLOCK | O_NOCTTY;

struct Refused {};
void check(bool ok) {
  if (!ok) throw Refused{};
}

void js(napi_status status) { check(status == napi_ok); }

class Fd {
 public:
  explicit Fd(int fd) : fd_(fd) { check(fd_ >= 0); }
  ~Fd() { if (fd_ >= 0) close(fd_); }
  Fd(Fd&& other) noexcept : fd_(other.fd_) { other.fd_ = -1; }
  Fd(const Fd&) = delete;
  int get() const { return fd_; }

 private:
  int fd_;
};

std::string nfc(std::string_view bytes) {
#if defined(__APPLE__)
  auto input = CFStringCreateWithBytes(kCFAllocatorDefault,
      reinterpret_cast<const UInt8*>(bytes.data()), bytes.size(),
      kCFStringEncodingUTF8, false);
  if (!input) return {};
  auto normalized = CFStringCreateMutableCopy(kCFAllocatorDefault, 0, input);
  CFRelease(input);
  check(normalized != nullptr);
  CFStringNormalize(normalized, kCFStringNormalizationFormC);
  const CFRange range = CFRangeMake(0, CFStringGetLength(normalized));
  char result[max_path + 1];
  CFIndex length = 0;
  const CFIndex converted = CFStringGetBytes(normalized, range, kCFStringEncodingUTF8,
      0, false, reinterpret_cast<UInt8*>(result), sizeof(result), &length);
  CFRelease(normalized);
  if (converted != range.length) return {};
  return std::string(result, static_cast<size_t>(length));
#else
  for (unsigned char byte : bytes) if (byte >= 0x80) return {};
  return std::string(bytes);
#endif
}

bool name_ok(std::string_view name) {
  if (name.empty() || name.size() > max_name || name.back() == '.' || name.back() == ' ' ||
      name.find("\xEF\xBF\xBD") != name.npos) return false;
  for (unsigned char c : name) {
    if (c < 32 || c == 127 || std::string_view("/\\:*?\"<>|~").find(c) != name.npos) return false;
  }
  return true;
}

std::string string_arg(napi_env env, napi_value value) {
  char buffer[max_path + 1];
  size_t length, copied;
  js(napi_get_value_string_utf8(env, value, nullptr, 0, &length));
  check(length > 0 && length <= max_path);
  js(napi_get_value_string_utf8(env, value, buffer, sizeof(buffer), &copied));
  check(copied == length && !std::memchr(buffer, 0, length));
  auto result = nfc({buffer, length});
  check(!result.empty() && result.size() <= max_path);
  return result;
}

size_t size_arg(napi_env env, napi_value value, size_t max) {
  double number;
  js(napi_get_value_double(env, value, &number));
  check(number >= 0 && number <= static_cast<double>(max) && std::floor(number) == number);
  return static_cast<size_t>(number);
}

std::vector<std::string> parts(std::string_view path, bool absolute) {
  if (!absolute && path == ".") return {};
  check((path.front() == '/') == absolute);
  if (absolute) path.remove_prefix(1);
  std::vector<std::string> result;
  for (;;) {
    const auto slash = path.find('/');
    const auto name = path.substr(0, slash);
    check(name_ok(name) && result.size() < max_parts);
    result.emplace_back(name);
    if (slash == path.npos) break;
    path.remove_prefix(slash + 1);
  }
  if (absolute) {
    const auto& first = result.front();
    check(first != "dev" && first != "etc" && first != "proc" && first != "run" &&
        first != "sys" && first != "net" && first != "home");
  }
  return result;
}

bool regular(const struct stat& stat) {
  return S_ISREG(stat.st_mode) && stat.st_nlink == 1;
}

bool same(const struct stat& a, const struct stat& b) {
#if defined(__APPLE__)
  const auto ac = a.st_ctimespec, bc = b.st_ctimespec;
  const auto am = a.st_mtimespec, bm = b.st_mtimespec;
#else
  const auto ac = a.st_ctim, bc = b.st_ctim;
  const auto am = a.st_mtim, bm = b.st_mtim;
#endif
  return a.st_dev == b.st_dev && a.st_ino == b.st_ino && a.st_mode == b.st_mode &&
      a.st_nlink == b.st_nlink && a.st_size == b.st_size &&
      ac.tv_sec == bc.tv_sec && ac.tv_nsec == bc.tv_nsec &&
      am.tv_sec == bm.tv_sec && am.tv_nsec == bm.tv_nsec;
}

#if defined(__APPLE__)
using Mount = struct statfs;
constexpr std::string_view data_mount = "/System/Volumes/Data";

Mount mount_of(int fd) {
  Mount mount{};
  check(fstatfs(fd, &mount) == 0 && (mount.f_flags & MNT_LOCAL) &&
      std::string_view(mount.f_fstypename) == "apfs");
  return mount;
}

bool same_mount(const Mount& a, const Mount& b) {
  return std::memcmp(&a.f_fsid, &b.f_fsid, sizeof(a.f_fsid)) == 0 &&
      std::strcmp(a.f_mntonname, b.f_mntonname) == 0;
}

bool data_path(std::string_view path) {
  return path == "/Users" || path == "/private" ||
      path.substr(0, 7) == "/Users/" || path.substr(0, 9) == "/private/";
}

void verify_path(int fd, const Mount& mount, std::string_view expected) {
  char path[MAXPATHLEN]{};
  check(fcntl(fd, F_GETPATH, path) == 0);
  const auto actual = nfc(path);
  if (actual == expected) return;
  check(std::string_view(mount.f_mntonname) == data_mount);
  if (data_path(expected)) {
    check(actual == std::string(data_mount) + std::string(expected));
  } else {
    check(expected.substr(0, data_mount.size()) == data_mount &&
        data_path(expected.substr(data_mount.size())) && actual == expected.substr(data_mount.size()));
  }
}

bool data_transition(std::string_view path) {
  return path == "/Users" || path == "/private" || path == data_mount;
}

bool allowed_transition(std::string_view path, const Mount& parent, const Mount& child) {
  return data_transition(path) && std::string_view(parent.f_mntonname) == "/" &&
      std::string_view(child.f_mntonname) == data_mount;
}
#else
using Mount = uint64_t;

Mount mount_of(int fd) {
  struct statx stat{};
  check(statx(fd, "", AT_EMPTY_PATH, STATX_MNT_ID, &stat) == 0 &&
      (stat.stx_mask & STATX_MNT_ID));
  return stat.stx_mnt_id;
}

bool same_mount(Mount a, Mount b) { return a == b; }
void verify_path(int, Mount, std::string_view) {}
bool data_transition(std::string_view) { return false; }
bool allowed_transition(std::string_view, Mount, Mount) { return false; }
#endif

struct Node {
  Fd fd;
  struct stat stat;
  Mount mount;
  std::string name;
  std::string path;
};

enum class Op { read, list, kind };

class Chain {
 public:
  Chain(const std::vector<std::string>& root, const std::vector<std::string>& relative, Op op) {
    Fd fd(open("/", open_flags | O_DIRECTORY));
    struct stat stat{};
    check(fstat(fd.get(), &stat) == 0 && S_ISDIR(stat.st_mode));
    auto mount = mount_of(fd.get());
    nodes_.push_back({std::move(fd), stat, mount, {}, "/"});
    for (const auto& name : root) pin(name, true, false, true);
    for (size_t i = 0; i < relative.size(); ++i) {
      const bool last = i + 1 == relative.size();
      pin(relative[i], !last || op == Op::list, last && op == Op::read, false);
    }
    verify();
  }

  const Node& target() const { return nodes_.back(); }

  void verify() const {
    for (size_t i = nodes_.size(); i-- > 0;) {
      const auto& node = nodes_[i];
      struct stat stat{};
      check(fstat(node.fd.get(), &stat) == 0 && same(node.stat, stat) &&
          same_mount(node.mount, mount_of(node.fd.get())));
      verify_path(node.fd.get(), node.mount, node.path);
      const int status = i == 0 ? lstat("/", &stat) :
          fstatat(nodes_[i - 1].fd.get(), node.name.c_str(), &stat, AT_SYMLINK_NOFOLLOW);
      check(status == 0 && same(node.stat, stat));
    }
  }

 private:
  void pin(const std::string& name, bool directory, bool file, bool root) {
    const auto& parent = target();
    auto path = (parent.path == "/" ? "" : parent.path) + "/" + name;
    check(path.size() <= max_path);
    struct stat before{}, after{};
    check(fstatat(parent.fd.get(), name.c_str(), &before, AT_SYMLINK_NOFOLLOW) == 0);
    check((!file && S_ISDIR(before.st_mode)) || (!directory && regular(before)));
    const bool can_transition = root && data_transition(path);
    check(before.st_dev == parent.stat.st_dev || can_transition);
    int flags = open_flags;
    if (S_ISDIR(before.st_mode)) flags |= O_DIRECTORY;
#if defined(__APPLE__)
    else if (!file) flags |= O_EVTONLY;
#endif
    Fd fd(MAC_READ_OPENAT(parent.fd.get(), name.c_str(), flags));
    check(fstat(fd.get(), &after) == 0 && same(before, after));
    auto mount = mount_of(fd.get());
    if (after.st_dev != parent.stat.st_dev || !same_mount(parent.mount, mount)) {
      check(can_transition && allowed_transition(path, parent.mount, mount));
    }
    verify_path(fd.get(), mount, path);
    nodes_.push_back({std::move(fd), after, mount, name, std::move(path)});
  }

  std::vector<Node> nodes_;
};

napi_value js_string(napi_env env, std::string_view string) {
  napi_value result;
  js(napi_create_string_utf8(env, string.data(), string.size(), &result));
  return result;
}

napi_value read_file(napi_env env, const Node& node, size_t limit) {
  check(regular(node.stat) && node.stat.st_size >= 0 &&
      static_cast<uintmax_t>(node.stat.st_size) <= limit);
  const auto size = static_cast<size_t>(node.stat.st_size);
  std::vector<char> bytes(size + 1);
  size_t used = 0;
  while (used < bytes.size()) {
    const auto count = MAC_READ_READ(node.fd.get(), bytes.data() + used, bytes.size() - used);
    if (count < 0 && errno == EINTR) continue;
    check(count >= 0);
    if (count == 0) break;
    used += static_cast<size_t>(count);
  }
  check(used == size);
  napi_value result;
  js(napi_create_buffer_copy(env, size, bytes.data(), nullptr, &result));
  return result;
}

napi_value list_names(napi_env env, const Node& node, size_t limit) {
  check(S_ISDIR(node.stat.st_mode));
  const int copy = fcntl(node.fd.get(), F_DUPFD_CLOEXEC, 0);
  check(copy >= 0);
  DIR* directory = fdopendir(copy);
  if (!directory) {
    close(copy);
    throw Refused{};
  }
  const auto close_directory = [](DIR* stream) { closedir(stream); };
  std::unique_ptr<DIR, decltype(close_directory)> stream(directory, close_directory);
  napi_value names;
  js(napi_create_array(env, &names));
  size_t visible = 0, visited = 0;
  while (visited <= limit) {
    errno = 0;
    const auto entry = MAC_READ_READDIR(stream.get());
    if (!entry) {
      check(errno == 0);
      break;
    }
    const std::string_view raw(entry->d_name);
    if (raw == "." || raw == "..") continue;
    if (++visited > limit) break;
    auto name = nfc(raw);
    if (!name_ok(name)) continue;
    const auto index = std::to_string(visible++);
    const napi_property_descriptor property = {
        index.c_str(), nullptr, nullptr, nullptr, nullptr, js_string(env, name),
        napi_default_jsproperty, nullptr};
    js(napi_define_properties(env, names, 1, &property));
  }
  napi_value count, result;
  js(napi_create_uint32(env, static_cast<uint32_t>(visited), &count));
  js(napi_create_object(env, &result));
  const napi_property_descriptor properties[] = {
      {"names", nullptr, nullptr, nullptr, nullptr, names, napi_default_jsproperty, nullptr},
      {"visited", nullptr, nullptr, nullptr, nullptr, count, napi_default_jsproperty, nullptr}};
  js(napi_define_properties(env, result, 2, properties));
  return result;
}

template <Op op>
napi_value run(napi_env env, napi_callback_info info) {
  try {
    size_t argc = 4;
    napi_value args[4]{};
    js(napi_get_cb_info(env, info, &argc, args, nullptr, nullptr));
    check(argc == (op == Op::kind ? 2u : 3u));
    const auto root = parts(string_arg(env, args[0]), true);
    const auto relative = parts(string_arg(env, args[1]), false);
    const auto limit = op == Op::kind ? 0 :
        size_arg(env, args[2], op == Op::read ? max_bytes : max_entries);
    Chain chain(root, relative, op);
    const auto& node = chain.target();
    napi_value result;
    if constexpr (op == Op::kind) {
      result = js_string(env, S_ISDIR(node.stat.st_mode) ? "directory" : "file");
    } else if constexpr (op == Op::read) {
      result = read_file(env, node, limit);
    } else {
      result = list_names(env, node, limit);
    }
    chain.verify();
    return result;
  } catch (...) {
    if constexpr (op == Op::kind) {
      napi_value skip;
      if (napi_create_string_utf8(env, "skip", 4, &skip) == napi_ok) return skip;
    }
    napi_throw_error(env, nullptr, "WORKSPACE_READ_REFUSED");
    return nullptr;
  }
}

}

NAPI_MODULE_INIT() {
  const napi_property_descriptor functions[] = {
      {"read", nullptr, run<Op::read>, nullptr, nullptr, nullptr, napi_default, nullptr},
      {"list", nullptr, run<Op::list>, nullptr, nullptr, nullptr, napi_default, nullptr},
      {"kind", nullptr, run<Op::kind>, nullptr, nullptr, nullptr, napi_default, nullptr}};
  if (napi_define_properties(env, exports, 3, functions) != napi_ok) return nullptr;
  return exports;
}
