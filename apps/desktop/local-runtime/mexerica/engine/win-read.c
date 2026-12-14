#define WIN32_LEAN_AND_MEAN
#define _WIN32_WINNT 0x0A00
#define NAPI_VERSION 8

#include <windows.h>
#include <winternl.h>
#include <node_api.h>
#include <stddef.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <wchar.h>

#ifdef _MSC_VER
#include <delayimp.h>

static FARPROC WINAPI current_node(unsigned event, PDelayLoadInfo info) {
  (void)info;
  return event == dliNotePreLoadLibrary ? (FARPROC)GetModuleHandleW(NULL) : NULL;
}

const PfnDliHook __pfnDliNotifyHook2 = current_node;
#endif

#ifndef OBJ_DONT_REPARSE
#define OBJ_DONT_REPARSE 0x00001000L
#endif

enum {
  path_limit = 1024,
  name_limit = 255,
  depth_limit = 20,
  max_read = 1024 * 1024,
  max_list = 2048,
  final_capacity = 64 + 2 * path_limit
};

typedef enum { inspect, read_file, list_directory } operation;

typedef struct {
  FILE_ID_INFO id;
  FILE_BASIC_INFO basic;
  FILE_STANDARD_INFO standard;
} snapshot;

typedef struct {
  HANDLE handle;
  WCHAR *name;
  snapshot state;
} entry;

typedef struct {
  WCHAR drive[4];
  WCHAR volume[64];
  WCHAR root[path_limit + 1];
  WCHAR relative[path_limit + 1];
  entry chain[1 + 2 * depth_limit];
  size_t count;
  size_t root_count;
  operation op;
} scope;

static BOOL utf8_fits(const WCHAR *text, size_t length, int limit) {
  if (length == 0) return FALSE;
  int bytes = WideCharToMultiByte(CP_UTF8, WC_ERR_INVALID_CHARS, text, (int)length,
                                 NULL, 0, NULL, NULL);
  return bytes > 0 && bytes <= limit;
}

static BOOL valid_name(const WCHAR *name, size_t length) {
  if (length > name_limit || !utf8_fits(name, length, name_limit)) return FALSE;
  if (name[length - 1] == L'.' || name[length - 1] == L' ') return FALSE;
  for (size_t i = 0; i < length; ++i) {
    WCHAR c = name[i];
    if (c < 32 || (c >= 0x7f && c <= 0x9f) || c == 0xfffd ||
        wcschr(L"\\/:*?\"<>|~", c)) return FALSE;
  }

  WCHAR stem[name_limit + 1];
  size_t n = 0;
  while (n < length && name[n] != L'.') {
    WCHAR c = name[n];
    stem[n++] = c >= L'a' && c <= L'z' ? c - (L'a' - L'A') : c;
  }
  while (n && stem[n - 1] == L' ') --n;
  stem[n] = L'\0';
  if (!wcscmp(stem, L"CON") || !wcscmp(stem, L"PRN") ||
      !wcscmp(stem, L"AUX") || !wcscmp(stem, L"NUL") ||
      !wcscmp(stem, L"CONIN$") || !wcscmp(stem, L"CONOUT$") ||
      !wcscmp(stem, L"CLOCK$")) return FALSE;
  return n != 4 || (wcsncmp(stem, L"COM", 3) && wcsncmp(stem, L"LPT", 3)) ||
         !wcschr(L"0123456789\u00b9\u00b2\u00b3", stem[3]);
}

static BOOL path_string(napi_env env, napi_value input, WCHAR *out) {
  char16_t units[path_limit + 1];
  size_t length;
  if (napi_get_value_string_utf16(env, input, NULL, 0, &length) != napi_ok ||
      !length || length > path_limit ||
      napi_get_value_string_utf16(env, input, units, path_limit + 1, &length) != napi_ok)
    return FALSE;
  for (size_t i = 0; i < length; ++i) {
    if (!units[i]) return FALSE;
    out[i] = (WCHAR)units[i];
  }
  out[length] = L'\0';
  return utf8_fits(out, length, path_limit);
}

static BOOL split(scope *s, WCHAR *path, BOOL absolute) {
  if (!*path) return absolute;
  for (size_t depth = 0; depth < depth_limit; ++depth) {
    size_t n = wcscspn(path, absolute ? L"/\\" : L"/");
    if (!valid_name(path, n)) return FALSE;
    BOOL last = path[n] == L'\0';
    path[n] = L'\0';
    s->chain[s->count++].name = path;
    if (last || (absolute && !path[n + 1])) return TRUE;
    path += n + 1;
  }
  return FALSE;
}

static BOOL parse(scope *s, napi_env env, napi_value *args) {
  if (!path_string(env, args[0], s->root) || !path_string(env, args[1], s->relative))
    return FALSE;
  WCHAR drive = s->root[0];
  if (drive >= L'a' && drive <= L'z') drive -= L'a' - L'A';
  if (drive < L'A' || drive > L'Z' || s->root[1] != L':' ||
      (s->root[2] != L'\\' && s->root[2] != L'/')) return FALSE;
  wcscpy(s->drive, L"A:\\");
  s->drive[0] = drive;
  s->count = 1;
  if (!split(s, s->root + 3, TRUE)) return FALSE;
  s->root_count = s->count;
  if (s->op == read_file && !wcscmp(s->relative, L".")) return FALSE;
  return !wcscmp(s->relative, L".") || split(s, s->relative, FALSE);
}

static BOOL local_volume(const WCHAR *drive, WCHAR *volume) {
  WCHAR drive_name[] = { drive[0], L':', L'\0' };
  const WCHAR prefix[] = L"\\Device\\HarddiskVolume";
  WCHAR drive_target[1024], volume_target[1024];
  const size_t prefix_length = ARRAYSIZE(prefix) - 1;
  if (!QueryDosDeviceW(drive_name, drive_target, ARRAYSIZE(drive_target)) ||
      wcsncmp(drive_target, prefix, prefix_length)) return FALSE;
  const WCHAR *number = drive_target + prefix_length;
  if (!*number || number[wcsspn(number, L"0123456789")] ||
      !GetVolumeNameForVolumeMountPointW(drive, volume, 64)) return FALSE;
  size_t n = wcslen(volume);
  if (n != 49 || wcsncmp(volume, L"\\\\?\\Volume{", 11) ||
      volume[47] != L'}' || volume[48] != L'\\') return FALSE;
  volume[48] = L'\0';
  BOOL mapped = QueryDosDeviceW(volume + 4, volume_target, ARRAYSIZE(volume_target)) &&
                !wcscmp(drive_target, volume_target);
  volume[48] = L'\\';
  return mapped && GetDriveTypeW(volume) == DRIVE_FIXED;
}

static BOOL supported_volume(HANDLE handle) {
  WCHAR format[16];
  return GetVolumeInformationByHandleW(handle, NULL, 0, NULL, NULL, NULL,
                                       format, ARRAYSIZE(format)) &&
         !wcscmp(format, L"NTFS");
}

static HANDLE open_volume(const WCHAR *volume) {
  return CreateFileW(volume, FILE_TRAVERSE | FILE_LIST_DIRECTORY | FILE_READ_ATTRIBUTES,
                     FILE_SHARE_READ, NULL, OPEN_EXISTING,
                     FILE_FLAG_BACKUP_SEMANTICS | FILE_FLAG_OPEN_REPARSE_POINT, NULL);
}

static HANDLE open_child(HANDLE parent, WCHAR *name, operation op) {
  USHORT bytes = (USHORT)(wcslen(name) * sizeof(WCHAR));
  UNICODE_STRING leaf = { bytes, bytes, name };
  OBJECT_ATTRIBUTES attrs;
  InitializeObjectAttributes(&attrs, &leaf, OBJ_DONT_REPARSE, parent, NULL);
  IO_STATUS_BLOCK io;
  HANDLE out = INVALID_HANDLE_VALUE;
  ULONG options = FILE_OPEN_REPARSE_POINT | FILE_SYNCHRONOUS_IO_NONALERT;
  if (op == list_directory) options |= FILE_DIRECTORY_FILE;
  if (op == read_file) options |= FILE_NON_DIRECTORY_FILE;
  if (NtCreateFile(&out, FILE_READ_DATA | FILE_READ_ATTRIBUTES | SYNCHRONIZE, &attrs, &io,
                   NULL, 0, FILE_SHARE_READ, FILE_OPEN, options, NULL, 0) < 0)
    return INVALID_HANDLE_VALUE;
  return out;
}

static BOOL directory(const snapshot *state) {
  return state->standard.Directory != 0;
}

static BOOL safe_attributes(DWORD attributes) {
  return !(attributes & (FILE_ATTRIBUTE_DEVICE | FILE_ATTRIBUTE_REPARSE_POINT |
                          FILE_ATTRIBUTE_OFFLINE | FILE_ATTRIBUTE_VIRTUAL |
                          FILE_ATTRIBUTE_RECALL_ON_OPEN | FILE_ATTRIBUTE_RECALL_ON_DATA_ACCESS));
}

static BOOL describe(HANDLE handle, snapshot *state) {
  return GetFileType(handle) == FILE_TYPE_DISK &&
         GetFileInformationByHandleEx(handle, FileBasicInfo, &state->basic, sizeof(state->basic)) &&
         safe_attributes(state->basic.FileAttributes) &&
         GetFileInformationByHandleEx(handle, FileStandardInfo, &state->standard,
                                      sizeof(state->standard)) &&
         !state->standard.DeletePending &&
         (directory(state) || state->standard.NumberOfLinks == 1) &&
         GetFileInformationByHandleEx(handle, FileIdInfo, &state->id, sizeof(state->id));
}

static BOOL unchanged(const snapshot *before, const snapshot *after, BOOL contents) {
  return before->id.VolumeSerialNumber == after->id.VolumeSerialNumber &&
         !memcmp(&before->id.FileId, &after->id.FileId, sizeof(before->id.FileId)) &&
         before->basic.FileAttributes == after->basic.FileAttributes &&
         directory(before) == directory(after) &&
         (!contents ||
          (before->standard.EndOfFile.QuadPart == after->standard.EndOfFile.QuadPart &&
           before->basic.ChangeTime.QuadPart == after->basic.ChangeTime.QuadPart &&
           before->basic.LastWriteTime.QuadPart == after->basic.LastWriteTime.QuadPart));
}

static BOOL canonical(HANDLE handle, const WCHAR *expected) {
  WCHAR current[final_capacity];
  DWORD n = GetFinalPathNameByHandleW(handle, current, ARRAYSIZE(current),
                                     FILE_NAME_NORMALIZED | VOLUME_NAME_GUID);
  return n && n < ARRAYSIZE(current) && !wcscmp(current, expected);
}

static operation entry_op(const scope *s, size_t i) {
  if (i + 1 == s->count && (i >= s->root_count || s->op != inspect)) return s->op;
  return list_directory;
}

static void extend(WCHAR *expected, const WCHAR *name) {
  size_t n = wcslen(expected);
  if (expected[n - 1] != L'\\') expected[n++] = L'\\';
  wcscpy(expected + n, name);
}

static BOOL pin(scope *s) {
  if (!local_volume(s->drive, s->volume)) return FALSE;
  WCHAR expected[final_capacity];
  wcscpy(expected, s->volume);
  for (size_t i = 0; i < s->count; ++i) {
    entry *node = &s->chain[i];
    if (i) extend(expected, node->name);
    HANDLE handle = i ? open_child(s->chain[i - 1].handle, node->name, entry_op(s, i))
                      : open_volume(s->volume);
    if (handle == INVALID_HANDLE_VALUE) return FALSE;
    node->handle = handle;
    if (!describe(handle, &node->state) || !canonical(handle, expected) ||
        (i ? node->state.id.VolumeSerialNumber != s->chain[0].state.id.VolumeSerialNumber
           : !directory(&node->state) || !supported_volume(handle)))
      return FALSE;
  }
  return TRUE;
}

static BOOL verify(const scope *s) {
  WCHAR volume[64], expected[final_capacity];
  if (!local_volume(s->drive, volume) || wcscmp(s->volume, volume)) return FALSE;
  wcscpy(expected, volume);
  for (size_t i = 0; i < s->count; ++i) {
    const entry *node = &s->chain[i];
    if (i) extend(expected, node->name);
    BOOL contents = i + 1 == s->count;
    snapshot pinned, reopened;
    if (!describe(node->handle, &pinned) || !unchanged(&node->state, &pinned, contents) ||
        !canonical(node->handle, expected)) return FALSE;
    HANDLE again = i ? open_child(s->chain[i - 1].handle, node->name, entry_op(s, i))
                     : open_volume(volume);
    if (again == INVALID_HANDLE_VALUE) return FALSE;
    BOOL same = describe(again, &reopened) && unchanged(&node->state, &reopened, contents) &&
                canonical(again, expected);
    CloseHandle(again);
    if (!same) return FALSE;
  }
  return local_volume(s->drive, volume) && !wcscmp(s->volume, volume);
}

static napi_value read_result(napi_env env, const entry *target, DWORD limit) {
  LONGLONG size = target->state.standard.EndOfFile.QuadPart;
  if (size < 0 || size > limit || directory(&target->state)) return NULL;
  DWORD length = (DWORD)size, done = 0;
  unsigned char *bytes = malloc((size_t)length + 1);
  if (!bytes) return NULL;
  BOOL ok = TRUE;
  while (done <= length) {
    DWORD got = 0;
    ok = ReadFile(target->handle, bytes + done, length + 1 - done, &got, NULL);
    if (!ok || !got) break;
    done += got;
  }
  napi_value value = NULL;
  if (ok && done == length &&
      napi_create_buffer_copy(env, length, bytes, NULL, &value) != napi_ok) value = NULL;
  free(bytes);
  return value;
}

static BOOL property(napi_env env, napi_value object, const char *name, napi_value value) {
  napi_property_descriptor desc = { 0 };
  desc.utf8name = name;
  desc.value = value;
  desc.attributes = napi_default_jsproperty;
  return napi_define_properties(env, object, 1, &desc) == napi_ok;
}

static BOOL add_name(napi_env env, napi_value names, DWORD index, const WCHAR *name, size_t n) {
  char16_t units[name_limit];
  char key[16];
  for (size_t i = 0; i < n; ++i) units[i] = (char16_t)name[i];
  snprintf(key, sizeof(key), "%lu", (unsigned long)index);
  napi_value text;
  return napi_create_string_utf16(env, units, n, &text) == napi_ok &&
         property(env, names, key, text);
}

static BOOL enumerate(napi_env env, HANDLE handle, napi_value names, DWORD limit, DWORD *visited) {
  union {
    FILE_ID_BOTH_DIR_INFO align;
    unsigned char bytes[4096];
  } batch;
  DWORD count = 0;
  FILE_INFO_BY_HANDLE_CLASS cls = FileIdBothDirectoryRestartInfo;
  while (GetFileInformationByHandleEx(handle, cls, batch.bytes, sizeof(batch.bytes))) {
    cls = FileIdBothDirectoryInfo;
    for (size_t offset = 0;;) {
      const FILE_ID_BOTH_DIR_INFO *info = (const void *)(batch.bytes + offset);
      const size_t header = offsetof(FILE_ID_BOTH_DIR_INFO, FileName);
      size_t remaining = sizeof(batch.bytes) - offset;
      DWORD next = info->NextEntryOffset;
      DWORD length = info->FileNameLength;
      if ((length % sizeof(WCHAR)) || length > remaining - header ||
          (next && (next < header + length || next > remaining - header ||
                    next % __alignof(FILE_ID_BOTH_DIR_INFO)))) return FALSE;
      size_t n = length / sizeof(WCHAR);
      const WCHAR *name = info->FileName;
      BOOL dot = n == 1 && name[0] == L'.';
      BOOL dotdot = n == 2 && name[0] == L'.' && name[1] == L'.';
      if (!dot && !dotdot) {
        if (++*visited > limit) return TRUE;
        if (safe_attributes(info->FileAttributes) && valid_name(name, n) &&
            !add_name(env, names, count++, name, n)) return FALSE;
      }
      if (!next) break;
      offset += next;
    }
  }
  return GetLastError() == ERROR_NO_MORE_FILES;
}

static napi_value list_result(napi_env env, const entry *target, DWORD limit) {
  napi_value names, visited, result;
  DWORD visits = 0;
  if (!directory(&target->state) || napi_create_array(env, &names) != napi_ok ||
      !enumerate(env, target->handle, names, limit, &visits) ||
      napi_create_uint32(env, visits, &visited) != napi_ok ||
      napi_create_object(env, &result) != napi_ok ||
      !property(env, result, "names", names) || !property(env, result, "visited", visited))
    return NULL;
  return result;
}

static napi_value run(napi_env env, napi_callback_info info, operation op) {
  scope s = { 0 };
  s.op = op;
  napi_value args[4], output = NULL;
  size_t argc = ARRAYSIZE(args);
  double amount = 0;
  BOOL valid = napi_get_cb_info(env, info, &argc, args, NULL, NULL) == napi_ok &&
               argc == (op == inspect ? 2u : 3u);
  if (valid && op != inspect)
    valid = napi_get_value_double(env, args[2], &amount) == napi_ok &&
            amount >= 0 && amount <= (op == read_file ? max_read : max_list) &&
            (DWORD)amount == amount;
  BOOL is_directory = FALSE, checked = FALSE;
  if (valid && parse(&s, env, args) && pin(&s) && verify(&s)) {
    const entry *target = &s.chain[s.count - 1];
    is_directory = directory(&target->state);
    if (op == read_file) output = read_result(env, target, (DWORD)amount);
    if (op == list_directory) output = list_result(env, target, (DWORD)amount);
    checked = verify(&s);
  }
  while (s.count) {
    HANDLE handle = s.chain[--s.count].handle;
    if (handle) CloseHandle(handle);
  }
  if (op == inspect) {
    const char *kind = checked ? (is_directory ? "directory" : "file") : "skip";
    if (napi_create_string_utf8(env, kind, NAPI_AUTO_LENGTH, &output) == napi_ok) return output;
  }
  if (checked && output) return output;
  napi_throw_error(env, NULL, "WORKSPACE_READ_REFUSED");
  return NULL;
}

static napi_value read_entry(napi_env env, napi_callback_info info) { return run(env, info, read_file); }
static napi_value list_entry(napi_env env, napi_callback_info info) { return run(env, info, list_directory); }
static napi_value kind_entry(napi_env env, napi_callback_info info) { return run(env, info, inspect); }

NAPI_MODULE_INIT() {
  const napi_property_descriptor methods[] = {
    { .utf8name = "read", .method = read_entry, .attributes = napi_default_method },
    { .utf8name = "list", .method = list_entry, .attributes = napi_default_method },
    { .utf8name = "kind", .method = kind_entry, .attributes = napi_default_method }
  };
  return napi_define_properties(env, exports, ARRAYSIZE(methods), methods) == napi_ok ? exports : NULL;
}
