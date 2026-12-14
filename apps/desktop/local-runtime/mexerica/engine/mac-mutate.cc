#include "mac-workspace-path.h"

#include <cstdio>
#include <cstdlib>
#include <optional>

namespace {

struct Unknown {};
struct Image {
  std::string text;
  mode_t mode;
};

constexpr size_t limit = 32768;
constexpr auto refused_code = "WORKSPACE_MUTATION_REFUSED";
constexpr auto unknown_code = "WORKSPACE_MUTATION_OUTCOME_UNKNOWN";

std::string contents(int fd, const struct stat& before) {
  check(regular(before) && !(before.st_mode & 07000) && before.st_size >= 0 &&
        static_cast<size_t>(before.st_size) <= limit);
  std::string bytes(static_cast<size_t>(before.st_size) + 1, '\0');
  size_t used = 0;
  while (used < bytes.size()) {
    const auto n = pread(fd, bytes.data() + used, bytes.size() - used, used);
    if (n < 0 && errno == EINTR) continue;
    check(n >= 0);
    if (!n) break;
    used += static_cast<size_t>(n);
  }
  struct stat after{};
  check(used == static_cast<size_t>(before.st_size) && fstat(fd, &after) == 0 && same(before, after));
  bytes.resize(used);
  check(bytes.find('\0') == bytes.npos);
  return bytes;
}

std::optional<Image> argument(napi_env env, napi_value input) {
  napi_valuetype type;
  js(napi_typeof(env, input, &type));
  if (type == napi_null) return std::nullopt;
  check(type == napi_object);
  napi_value text, mode;
  js(napi_get_named_property(env, input, "text", &text));
  js(napi_get_named_property(env, input, "mode", &mode));
  size_t size, copied;
  js(napi_get_value_string_utf8(env, text, nullptr, 0, &size));
  check(size <= limit);
  std::string value(size + 1, '\0');
  js(napi_get_value_string_utf8(env, text, value.data(), value.size(), &copied));
  check(copied == size && !std::memchr(value.data(), 0, size));
  value.resize(size);
  return Image{value, static_cast<mode_t>(size_arg(env, mode, 0777))};
}

struct File {
  Fd fd;
  struct stat stat;
  Image image;
};

std::optional<File> inspect(const Node& parent, const std::string& name) {
  struct stat before{}, after{};
  if (fstatat(parent.fd.get(), name.c_str(), &before, AT_SYMLINK_NOFOLLOW) != 0) {
    check(errno == ENOENT);
    return std::nullopt;
  }
  check(regular(before) && before.st_dev == parent.stat.st_dev);
  Fd fd(openat(parent.fd.get(), name.c_str(), open_flags));
  check(fstat(fd.get(), &after) == 0 && same(before, after));
  const auto mount = mount_of(fd.get());
  check(same_mount(mount, parent.mount));
  verify_path(fd.get(), mount, parent.path + "/" + name);
  Image image{contents(fd.get(), after), static_cast<mode_t>(after.st_mode & 0777)};
  return File{std::move(fd), after, std::move(image)};
}

bool matches(const Node& parent, const std::string& name, const File& file, bool renamed) {
  struct stat pinned{}, listed{};
  if (fstat(file.fd.get(), &pinned) != 0 ||
      fstatat(parent.fd.get(), name.c_str(), &listed, AT_SYMLINK_NOFOLLOW) != 0 ||
      !same(pinned, listed)) return false;
  auto original = file.stat;
  if (renamed) {
#if defined(__APPLE__)
    original.st_ctimespec = pinned.st_ctimespec;
#else
    original.st_ctim = pinned.st_ctim;
#endif
  }
  return same(original, pinned) && contents(file.fd.get(), pinned) == file.image.text;
}

void move(int dir, const std::string& from, const std::string& to, bool exchange) {
#if defined(__APPLE__)
  check(renameatx_np(dir, from.c_str(), dir, to.c_str(), exchange ? RENAME_SWAP : RENAME_EXCL) == 0);
#else
  check(renameat2(dir, from.c_str(), dir, to.c_str(), exchange ? RENAME_EXCHANGE : RENAME_NOREPLACE) == 0);
#endif
}

void save(const Chain& chain, const std::string& name, const std::optional<File>& prior,
          const std::optional<Image>& next) {
  const auto& parent = chain.target();
  const int dir = parent.fd.get();
  unsigned char entropy[16];
  arc4random_buf(entropy, sizeof(entropy));
  std::string temp = ".workspace-mutation-";
  for (auto b : entropy) {
    temp += "0123456789abcdef"[b >> 4];
    temp += "0123456789abcdef"[b & 15];
  }
  std::optional<File> staged;
  if (next) {
    Fd fd(openat(dir, temp.c_str(), O_RDWR | O_CREAT | O_EXCL | O_CLOEXEC | O_NOFOLLOW, 0600));
    struct stat info{};
    check(write(fd.get(), next->text.data(), next->text.size()) == static_cast<ssize_t>(next->text.size()) &&
          fchmod(fd.get(), next->mode) == 0 && fsync(fd.get()) == 0 && fstat(fd.get(), &info) == 0);
    staged.emplace(File{std::move(fd), info, *next});
    check(matches(parent, temp, *staged, false));
  }
  chain.verifyParent();
  if (prior) check(matches(parent, name, *prior, false));
#ifdef MAC_MUTATION_RACE
  if (name == "race" || name == "race-fail-sync.txt" || name == "race-fail-cleanup-sync.txt") {
    move(dir, name, "saved", false);
    move(dir, "replacement", name, false);
  }
  unsigned syncs = 0;
#endif
  const auto sync = [&] {
#ifdef MAC_MUTATION_RACE
    ++syncs;
    check(name != "fail-sync.txt" && name != "race-fail-sync.txt" &&
          !(syncs == 2 && (name == "fail-cleanup-sync.txt" || name == "race-fail-cleanup-sync.txt")));
#endif
    int status;
    do {
      status = fsync(dir);
    } while (status != 0 && errno == EINTR);
    check(status == 0);
  };
  if (next) move(dir, temp, name, prior.has_value());
  else move(dir, name, temp, false);
#ifdef MAC_MUTATION_RACE
  if (name == "exit-after-dispatch.txt") std::_Exit(1);
#endif
  try {
    chain.verifyParent();
    if (staged) check(matches(parent, name, *staged, true));
    const bool rollback = prior && !matches(parent, temp, *prior, true);
    if (rollback) move(dir, temp, name, staged.has_value());
    sync();
    if (prior && (!rollback || staged)) {
      if (rollback) check(matches(parent, temp, *staged, true));
      check(unlinkat(dir, temp.c_str(), 0) == 0);
      sync();
    }
    if (!rollback) return;
  } catch (const Refused&) {
    throw Unknown{};
  }
  throw Refused{};
}

template <bool apply>
napi_value invoke(napi_env env, napi_callback_info info) {
  try {
    napi_value args[5]{}, result;
    size_t argc = 5;
    js(napi_get_cb_info(env, info, &argc, args, nullptr, nullptr));
    check(argc == (apply ? 4u : 2u));
    const auto root = parts(string_arg(env, args[0]), true);
    auto relative = parts(string_arg(env, args[1]), false);
    check(!relative.empty());
    const std::string name = relative.back();
    check(name.find(".workspace-mutation-") != 0);
    relative.pop_back();
    Chain chain(root, relative, Op::list);
    const auto prior = inspect(chain.target(), name);
    chain.verify();
    if constexpr (apply) {
      const auto before = argument(env, args[2]), after = argument(env, args[3]);
      check((before || after) && before.has_value() == prior.has_value());
      if (prior) check(before->mode == prior->image.mode && before->text == prior->image.text);
      js(napi_get_undefined(env, &result));
      save(chain, name, prior, after);
    } else if (prior) {
      napi_value text, mode;
      js(napi_create_object(env, &result));
      js(napi_create_string_utf8(env, prior->image.text.data(), prior->image.text.size(), &text));
      js(napi_create_uint32(env, prior->image.mode, &mode));
      js(napi_set_named_property(env, result, "text", text));
      js(napi_set_named_property(env, result, "mode", mode));
    } else js(napi_get_null(env, &result));
    return result;
  } catch (const Refused&) {
    napi_throw_error(env, refused_code, refused_code);
  } catch (...) {
    napi_throw_error(env, unknown_code, unknown_code);
  }
  return nullptr;
}
}

NAPI_MODULE_INIT() {
  const napi_property_descriptor entries[] = {
      {"inspect", nullptr, invoke<false>, nullptr, nullptr, nullptr, napi_default, nullptr},
      {"apply", nullptr, invoke<true>, nullptr, nullptr, nullptr, napi_default, nullptr}};
  if (napi_define_properties(env, exports, 2, entries) != napi_ok) return nullptr;
  return exports;
}
