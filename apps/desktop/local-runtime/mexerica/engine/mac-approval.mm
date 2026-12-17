// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
#import <Foundation/Foundation.h>
#import <LocalAuthentication/LocalAuthentication.h>
#import <Security/Security.h>
#import <CommonCrypto/CommonDigest.h>

#include <atomic>
#include <memory>

#include "mac-approval-input.h"

namespace {

struct Pending {
  napi_deferred deferred = nullptr;
  napi_async_work work = nullptr;
  mac_approval::Input input;
  NSData* expectedKey = nil;
  NSString* group = nil;
  LAContext* context = nil;
  NSData* signature = nil;
  std::atomic_bool cancelled{false};
  bool changed = false;
};

NSData* publicKeyBytes;
NSString* accessGroup;
Pending* pending;
NSString* const fingerprint = @"MexericaPilotApprovalFingerprintV1";
bool changedIdentity = false;

NSData* KeyTag() {
  return [@"computer.mexerica.desktop.pilot.engine.approval.v1" dataUsingEncoding:NSUTF8StringEncoding];
}

NSString* SignedAppAccessGroup() {
  SecCodeRef code = nullptr;
  if (SecCodeCopySelf(kSecCSDefaultFlags, &code) != errSecSuccess) return nil;
  SecRequirementRef requirement = nullptr;
  const OSStatus status = SecRequirementCreateWithString(
      CFSTR("anchor apple generic and identifier \"computer.mexerica.desktop.pilot\""),
      kSecCSDefaultFlags, &requirement);
  const bool valid = status == errSecSuccess &&
                     SecCodeCheckValidity(code, kSecCSDefaultFlags, requirement) == errSecSuccess;
  if (requirement) CFRelease(requirement);
  SecStaticCodeRef staticCode = nullptr;
  if (valid) SecCodeCopyStaticCode(code, kSecCSDefaultFlags, &staticCode);
  CFRelease(code);
  if (!staticCode) return nil;
  CFDictionaryRef information = nullptr;
  const OSStatus infoStatus =
      SecCodeCopySigningInformation(staticCode, kSecCSSigningInformation, &information);
  CFRelease(staticCode);
  NSDictionary* signing = CFBridgingRelease(information);
  if (infoStatus != errSecSuccess) return nil;
  NSString* team = signing[(__bridge id)kSecCodeInfoTeamIdentifier];
  if (![team isKindOfClass:[NSString class]] || team.length == 0) return nil;
  return [team stringByAppendingString:@".computer.mexerica.desktop.pilot"];
}

OSStatus FindKey(NSString* group, LAContext* context, SecKeyRef* key) {
  NSDictionary* query = @{
    (__bridge id)kSecClass : (__bridge id)kSecClassKey,
    (__bridge id)kSecAttrKeyClass : (__bridge id)kSecAttrKeyClassPrivate,
    (__bridge id)kSecAttrKeyType : (__bridge id)kSecAttrKeyTypeECSECPrimeRandom,
    (__bridge id)kSecAttrTokenID : (__bridge id)kSecAttrTokenIDSecureEnclave,
    (__bridge id)kSecAttrApplicationTag : KeyTag(),
    (__bridge id)kSecAttrAccessGroup : group,
    (__bridge id)kSecUseDataProtectionKeychain : @YES,
    (__bridge id)kSecUseAuthenticationContext : context,
    (__bridge id)kSecReturnRef : @YES,
    (__bridge id)kSecMatchLimit : (__bridge id)kSecMatchLimitAll,
  };
  CFTypeRef result = nullptr;
  const OSStatus status = SecItemCopyMatching((__bridge CFDictionaryRef)query, &result);
  id matches = CFBridgingRelease(result);
  if (status != errSecSuccess) return status;
  if (![matches isKindOfClass:[NSArray class]] || [matches count] != 1) return errSecParam;
  CFTypeRef item = (__bridge CFTypeRef)[matches firstObject];
  if (!item || CFGetTypeID(item) != SecKeyGetTypeID()) return errSecParam;
  *key = (SecKeyRef)CFRetain(item);
  return errSecSuccess;
}

bool CreateKey(NSString* group, LAContext* context) {
  constexpr auto flags = static_cast<SecAccessControlCreateFlags>(
      kSecAccessControlPrivateKeyUsage | kSecAccessControlBiometryCurrentSet |
      kSecAccessControlOr | kSecAccessControlDevicePasscode);
  SecAccessControlRef acl = SecAccessControlCreateWithFlags(
      kCFAllocatorDefault, kSecAttrAccessibleWhenUnlockedThisDeviceOnly, flags, nullptr);
  if (!acl) return false;
  NSDictionary* attributes = @{
    (__bridge id)kSecAttrKeyType : (__bridge id)kSecAttrKeyTypeECSECPrimeRandom,
    (__bridge id)kSecAttrKeySizeInBits : @256,
    (__bridge id)kSecAttrTokenID : (__bridge id)kSecAttrTokenIDSecureEnclave,
    (__bridge id)kSecUseDataProtectionKeychain : @YES,
    (__bridge id)kSecUseAuthenticationContext : context,
    (__bridge id)kSecPrivateKeyAttrs : @{
      (__bridge id)kSecAttrIsPermanent : @YES,
      (__bridge id)kSecAttrApplicationTag : KeyTag(),
      (__bridge id)kSecAttrAccessGroup : group,
      (__bridge id)kSecAttrAccessControl : (__bridge id)acl,
    },
  };
  SecKeyRef key = SecKeyCreateRandomKey((__bridge CFDictionaryRef)attributes, nullptr);
  CFRelease(acl);
  if (!key) return false;
  CFRelease(key);
  return true;
}

NSData* ExportPublicKey(SecKeyRef privateKey) {
  SecKeyRef key = SecKeyCopyPublicKey(privateKey);
  if (!key) return nil;
  NSData* bytes = CFBridgingRelease(SecKeyCopyExternalRepresentation(key, nullptr));
  CFRelease(key);
  if (bytes.length != 65 || static_cast<const unsigned char*>(bytes.bytes)[0] != 0x04) return nil;
  return bytes;
}

NSData* LoadPublicKey() {
  NSString* group = SignedAppAccessGroup();
  if (!group) return nil;
  LAContext* context = [[LAContext alloc] init];
  if (!context) return nil;
  context.interactionNotAllowed = YES;
  SecKeyRef key = nullptr;
  NSUserDefaults* defaults = NSUserDefaults.standardUserDefaults;
  NSData* known = [defaults dataForKey:fingerprint];
  OSStatus status = FindKey(group, context, &key);
  if (status == errSecItemNotFound && known) changedIdentity = true;
  if (status == errSecItemNotFound && !known && CreateKey(group, context)) {
    status = FindKey(group, context, &key);
  }
  NSData* bytes = nil;
  if (status == errSecSuccess) {
    bytes = ExportPublicKey(key);
    CFRelease(key);
  }
  [context invalidate];
  if (bytes) {
    unsigned char digest[CC_SHA256_DIGEST_LENGTH];
    CC_SHA256(bytes.bytes, static_cast<CC_LONG>(bytes.length), digest);
    NSData* actual = [NSData dataWithBytes:digest length:sizeof(digest)];
    if (known && ![known isEqualToData:actual]) {
      changedIdentity = true;
      return nil;
    }
    if (!known) [defaults setObject:actual forKey:fingerprint];
    accessGroup = group;
  }
  return bytes;
}

bool HasNoArgs(napi_env env, napi_callback_info info) {
  size_t argc = 1;
  napi_value argument;
  return napi_get_cb_info(env, info, &argc, &argument, nullptr, nullptr) == napi_ok && argc == 0;
}

napi_value PublicKey(napi_env env, napi_callback_info info) {
  if (!HasNoArgs(env, info)) {
    napi_throw_type_error(env, nullptr, "publicKey takes no arguments");
    return nullptr;
  }
  if (!publicKeyBytes) publicKeyBytes = LoadPublicKey();
  if (!publicKeyBytes) {
    napi_throw_error(env, changedIdentity ? "ERR_MAC_APPROVAL_CHANGED" : "ERR_MAC_APPROVAL_UNAVAILABLE",
                     "Mac approval key unavailable");
    return nullptr;
  }
  napi_value result;
  if (napi_create_buffer_copy(env, publicKeyBytes.length, publicKeyBytes.bytes, nullptr, &result) !=
      napi_ok) {
    napi_throw_error(env, "ERR_MAC_APPROVAL_UNAVAILABLE", "Mac approval key unavailable");
    return nullptr;
  }
  return result;
}

void Reject(napi_env env, napi_deferred deferred, const char* code, const char* message) {
  bool exception = false;
  napi_value error, codeValue, messageValue;
  if (napi_is_exception_pending(env, &exception) == napi_ok && exception &&
      napi_get_and_clear_last_exception(env, &error) == napi_ok) {
    napi_reject_deferred(env, deferred, error);
  } else if (napi_create_string_utf8(env, code, NAPI_AUTO_LENGTH, &codeValue) == napi_ok &&
             napi_create_string_utf8(env, message, NAPI_AUTO_LENGTH, &messageValue) == napi_ok &&
             napi_create_error(env, codeValue, messageValue, &error) == napi_ok) {
    napi_reject_deferred(env, deferred, error);
  }
}

void Execute(napi_env, void* data) {
  @autoreleasepool {
    auto* request = static_cast<Pending*>(data);
    if (request->cancelled) return;
    SecKeyRef key = nullptr;
    const auto status = FindKey(request->group, request->context, &key);
    if (status != errSecSuccess) {
      request->changed = status == errSecItemNotFound;
      return;
    }
    request->changed = ![request->expectedKey isEqualToData:ExportPublicKey(key)];
    if (!request->cancelled && !request->changed) {
      NSData* digest = [NSData dataWithBytes:request->input.digest.data()
                                      length:request->input.digest.size()];
      request->signature = CFBridgingRelease(SecKeyCreateSignature(
          key, kSecKeyAlgorithmECDSASignatureDigestX962SHA256, (__bridge CFDataRef)digest, nullptr));
    }
    CFRelease(key);
  }
}

void Complete(napi_env env, napi_status status, void* data) {
  std::unique_ptr<Pending> request(static_cast<Pending*>(data));
  [request->context invalidate];
  pending = nullptr;
  napi_value result;
  if (status == napi_ok && !request->cancelled && request->signature.length != 0 &&
      napi_create_buffer_copy(env, request->signature.length, request->signature.bytes, nullptr,
                              &result) == napi_ok) {
    napi_resolve_deferred(env, request->deferred, result);
  } else if (request->cancelled) {
    Reject(env, request->deferred, "ERR_MAC_APPROVAL_CANCELLED", "Mac approval cancelled");
  } else if (request->changed) {
    Reject(env, request->deferred, "ERR_MAC_APPROVAL_CHANGED", "Mac approval key changed");
  } else {
    Reject(env, request->deferred, "ERR_MAC_APPROVAL_REFUSED", "Mac approval refused");
  }
  napi_delete_async_work(env, request->work);
}

napi_value Sign(napi_env env, napi_callback_info info) {
  napi_value promise;
  napi_deferred deferred;
  if (napi_create_promise(env, &deferred, &promise) != napi_ok) return nullptr;
  auto request = std::make_unique<Pending>();
  if (!mac_approval::ReadInput(env, info, request->input)) {
    Reject(env, deferred, "ERR_MAC_APPROVAL_ARGUMENT",
           "Expected a 32-byte Buffer and a single-line UTF-8 summary of 1-512 bytes");
    return promise;
  }
  if (pending) {
    Reject(env, deferred, "ERR_MAC_APPROVAL_BUSY", "Another Mac approval is pending");
    return promise;
  }
  NSString* summary = [[NSString alloc] initWithBytes:request->input.summary.data()
                                               length:request->input.summarySize
                                             encoding:NSUTF8StringEncoding];
  NSString* trimmed = [summary
      stringByTrimmingCharactersInSet:NSCharacterSet.whitespaceAndNewlineCharacterSet];
  if (trimmed.length == 0 ||
      [summary rangeOfCharacterFromSet:NSCharacterSet.newlineCharacterSet].location != NSNotFound) {
    Reject(env, deferred, "ERR_MAC_APPROVAL_ARGUMENT", "Mac approval summary must be one line");
    return promise;
  }
  if (!publicKeyBytes) {
    Reject(env, deferred, "ERR_MAC_APPROVAL_UNAVAILABLE", "Mac approval key unavailable");
    return promise;
  }
  request->deferred = deferred;
  request->expectedKey = publicKeyBytes;
  request->group = accessGroup;
  request->context = [[LAContext alloc] init];
  request->context.touchIDAuthenticationAllowableReuseDuration = 0;
  request->context.localizedReason = summary;
  napi_value name;
  if (!request->context ||
      napi_create_string_utf8(env, "MacApproval", NAPI_AUTO_LENGTH, &name) != napi_ok ||
      napi_create_async_work(env, nullptr, name, Execute, Complete, request.get(), &request->work) !=
          napi_ok ||
      napi_queue_async_work(env, request->work) != napi_ok) {
    if (request->work) napi_delete_async_work(env, request->work);
    [request->context invalidate];
    Reject(env, deferred, "ERR_MAC_APPROVAL_UNAVAILABLE", "Mac approval unavailable");
    return promise;
  }
  pending = request.release();
  return promise;
}

napi_value Cancel(napi_env env, napi_callback_info info) {
  if (!HasNoArgs(env, info)) {
    napi_throw_type_error(env, nullptr, "cancel takes no arguments");
    return nullptr;
  }
  napi_value result;
  if (napi_get_boolean(env, pending != nullptr, &result) != napi_ok) return nullptr;
  if (pending) {
    pending->cancelled = true;
    [pending->context invalidate];
    napi_cancel_async_work(env, pending->work);
  }
  return result;
}

napi_value Remove(napi_env env, napi_callback_info info) {
  if (!HasNoArgs(env, info) || pending || !publicKeyBytes || !accessGroup ||
      ![SignedAppAccessGroup() isEqualToString:accessGroup]) {
    napi_throw_error(env, "ERR_MAC_APPROVAL_UNAVAILABLE", "Mac approval key unavailable");
    return nullptr;
  }
  LAContext* context = [[LAContext alloc] init];
  context.interactionNotAllowed = YES;
  SecKeyRef key = nullptr;
  bool removed = false;
  if (context && FindKey(accessGroup, context, &key) == errSecSuccess) {
    if ([publicKeyBytes isEqualToData:ExportPublicKey(key)]) {
      NSDictionary* query = @{
        (__bridge id)kSecClass : (__bridge id)kSecClassKey,
        (__bridge id)kSecValueRef : (__bridge id)key,
        (__bridge id)kSecAttrAccessGroup : accessGroup,
        (__bridge id)kSecAttrApplicationTag : KeyTag(),
        (__bridge id)kSecUseDataProtectionKeychain : @YES,
        (__bridge id)kSecUseAuthenticationContext : context,
      };
      removed = SecItemDelete((__bridge CFDictionaryRef)query) == errSecSuccess;
    }
    CFRelease(key);
  }
  [context invalidate];
  if (removed) {
    [NSUserDefaults.standardUserDefaults removeObjectForKey:fingerprint];
    publicKeyBytes = nil;
    accessGroup = nil;
  }
  napi_value result;
  if (napi_get_boolean(env, removed, &result) != napi_ok) return nullptr;
  return result;
}

napi_value Init(napi_env env, napi_value exports) {
  if (!NSThread.isMainThread) {
    napi_throw_error(env, "ERR_MAC_APPROVAL_UNAVAILABLE", "Mac approval needs the main thread");
    return nullptr;
  }
  const napi_property_descriptor methods[] = {
      {"publicKey", nullptr, PublicKey, nullptr, nullptr, nullptr, napi_default, nullptr},
      {"sign", nullptr, Sign, nullptr, nullptr, nullptr, napi_default, nullptr},
      {"cancel", nullptr, Cancel, nullptr, nullptr, nullptr, napi_default, nullptr},
      {"remove", nullptr, Remove, nullptr, nullptr, nullptr, napi_default, nullptr},
  };
  if (napi_define_properties(env, exports, 4, methods) != napi_ok) return nullptr;
  return exports;
}

}  // namespace

NAPI_MODULE(mac_approval, Init)
