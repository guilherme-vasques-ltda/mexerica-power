// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
#include "mac-approval-input.h"

static napi_value Inspect(napi_env env, napi_callback_info info) {
  mac_approval::Input input;
  napi_value result;
  if (!mac_approval::ReadInput(env, info, input)) {
    napi_throw_type_error(env, nullptr, "Invalid approval input");
    return nullptr;
  }
  if (napi_create_buffer_copy(env, input.digest.size(), input.digest.data(), nullptr, &result) !=
      napi_ok) {
    return nullptr;
  }
  return result;
}

static napi_value Init(napi_env env, napi_value) {
  napi_value inspect;
  if (napi_create_function(env, "inspect", NAPI_AUTO_LENGTH, Inspect, nullptr, &inspect) != napi_ok) {
    return nullptr;
  }
  return inspect;
}

NAPI_MODULE(mac_approval_input_test, Init)
