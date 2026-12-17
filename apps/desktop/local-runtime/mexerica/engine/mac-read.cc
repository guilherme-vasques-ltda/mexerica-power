#include "mac-workspace-path.h"

namespace {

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
