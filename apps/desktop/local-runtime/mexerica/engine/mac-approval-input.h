// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
#pragma once

#include <node_api.h>

#include <array>
#include <cstring>

namespace mac_approval {

struct Input {
  std::array<unsigned char, 32> digest{};
  std::array<char, 513> summary{};
  size_t summarySize = 0;
};

inline bool ReadInput(napi_env env, napi_callback_info info, Input& input) {
  size_t argc = 3;
  napi_value args[3];
  napi_valuetype type;
  napi_value global, bufferClass;
  bool isBuffer = false;
  napi_typedarray_type arrayType;
  size_t length = 0;
  void* bytes = nullptr;
  if (napi_get_cb_info(env, info, &argc, args, nullptr, nullptr) != napi_ok || argc != 2 ||
      napi_typeof(env, args[1], &type) != napi_ok || type != napi_string ||
      napi_get_global(env, &global) != napi_ok ||
      napi_get_named_property(env, global, "Buffer", &bufferClass) != napi_ok ||
      napi_instanceof(env, args[0], bufferClass, &isBuffer) != napi_ok || !isBuffer ||
      napi_get_typedarray_info(env, args[0], &arrayType, &length, &bytes, nullptr, nullptr) !=
          napi_ok ||
      arrayType != napi_uint8_array || length != input.digest.size() || !bytes ||
      napi_get_value_string_utf8(env, args[1], nullptr, 0, &input.summarySize) != napi_ok ||
      input.summarySize == 0 || input.summarySize >= input.summary.size()) {
    return false;
  }

  size_t written = 0;
  if (napi_get_value_string_utf8(env, args[1], input.summary.data(), input.summary.size(),
                                 &written) != napi_ok ||
      written != input.summarySize) {
    return false;
  }
  for (size_t i = 0; i < written; i++) {
    const auto byte = static_cast<unsigned char>(input.summary[i]);
    if (byte < 0x20 || byte == 0x7f) return false;
  }
  std::memcpy(input.digest.data(), bytes, input.digest.size());
  return true;
}

}  // namespace mac_approval
