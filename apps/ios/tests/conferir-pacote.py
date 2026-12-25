#!/usr/bin/env python3
"""Confere um .ipa do iPhone antes de ligar à loja. Só lê o arquivo; não acessa rede nem conta.

Uso: python3 -I conferir-pacote.py <arquivo.ipa> --versao 0.79.0 [--build N] [--sem-assinatura]
Sai com 1 se algo estiver errado. Não imprime identificador de time, certificado nem aparelho.
"""
import argparse, datetime, plistlib, struct, sys, zipfile

IDS = {"": "computer.mexerica.appios", "NuphosNotifications": "computer.mexerica.appios.notifications",
       "NuphosShare": "computer.mexerica.appios.share", "NuphosWidgets": "computer.mexerica.appios.widgets"}
MOTIVOS = {"UserDefaults": ["1C8F.1", "CA92.1"], "SystemBootTime": ["35F9.1"], "FileTimestamp": ["C617.1"], "ActiveKeyboards": ["54BD.1"]}
PERMISSOES = {"NSCalendarsFullAccessUsageDescription", "NSCameraUsageDescription", "NSContactsUsageDescription", "NSFaceIDUsageDescription",
              "NSLocationAlwaysAndWhenInUseUsageDescription", "NSLocationWhenInUseUsageDescription", "NSMicrophoneUsageDescription", "NSPhotoLibraryAddUsageDescription",
              "NSRemindersFullAccessUsageDescription", "NSSpeechRecognitionUsageDescription"}
# Símbolos importados que pedem motivo no manifesto, por categoria da Apple.
SIMBOLOS = {
    "UserDefaults": [b"_OBJC_CLASS_$_NSUserDefaults"],
    "SystemBootTime": [b"_mach_absolute_time\0", b"systemUptime\0"],
    "FileTimestamp": [b"_NSFileModificationDate\0", b"_NSFileCreationDate\0", b"_NSURLContentModificationDateKey\0", b"_NSURLCreationDateKey\0",
                      b"\0_stat\0", b"\0_fstat\0", b"\0_lstat\0", b"\0_fstatat\0", b"\0_getattrlist\0"],
    "DiskSpace": [b"_NSFileSystemFreeSize\0", b"_NSFileSystemSize\0", b"_NSURLVolumeAvailableCapacity", b"_NSURLVolumeTotalCapacityKey\0",
                  b"\0_statfs\0", b"\0_fstatfs\0", b"\0_statvfs\0", b"\0_fstatvfs\0"],
    "ActiveKeyboards": [b"activeInputModes\0"],
}
CARPLAY = "com.apple.developer.carplay-voice-based-conversation"
falhas = 0


def confere(ok, texto, detalhe=""):
    global falhas
    falhas += not ok
    print(("ok     " if ok else "FALHA  ") + texto + (f": {detalhe}" if detalhe and not ok else ""))


def direitos(binario):
    """Os entitlements assinados: bloco 0xfade7171 da assinatura."""
    i = binario.rfind(b"\xfa\xde\x71\x71")
    return plistlib.loads(binario[i + 8:i + struct.unpack(">I", binario[i + 4:i + 8])[0]]) if i >= 0 else None


def perfil(dados):
    i, f = dados.find(b"<?xml"), dados.find(b"</plist>")
    return plistlib.loads(dados[i:f + 8])


a = argparse.ArgumentParser()
a.add_argument("ipa"); a.add_argument("--versao", required=True); a.add_argument("--build"); a.add_argument("--sem-assinatura", action="store_true")
a = a.parse_args()
z = zipfile.ZipFile(a.ipa)
nomes = set(z.namelist())
apps = sorted({n.split("/")[1] for n in nomes if n.startswith("Payload/") and n.split("/")[1].endswith(".app")})
confere(len(apps) == 1, "um app no pacote", str(apps))
raiz = f"Payload/{apps[0]}/"
extras = sorted({n[len(raiz + 'PlugIns/'):].split("/")[0] for n in nomes if n.startswith(raiz + "PlugIns/")} - {""})
confere(extras == sorted(k + ".appex" for k in IDS if k), "três extensões", str(extras))
builds = set()
for nome, ident in IDS.items():
    base = raiz + (f"PlugIns/{nome}.appex/" if nome else "")
    quem = nome or "app"
    if base + "Info.plist" not in nomes:
        confere(False, f"{quem}: existe"); continue
    info = plistlib.loads(z.read(base + "Info.plist"))
    confere(info["CFBundleIdentifier"] == ident, f"{quem}: identificador", info["CFBundleIdentifier"])
    confere(info["CFBundleShortVersionString"] == a.versao, f"{quem}: versão {a.versao}", info["CFBundleShortVersionString"])
    builds.add(info["CFBundleVersion"])
    confere(info.get("DTPlatformName") == "iphoneos", f"{quem}: feito para aparelho", str(info.get("DTPlatformName")))
    usos = {}
    if base + "PrivacyInfo.xcprivacy" in nomes:
        m = plistlib.loads(z.read(base + "PrivacyInfo.xcprivacy"))
        usos = {u["NSPrivacyAccessedAPIType"].replace("NSPrivacyAccessedAPICategory", ""): sorted(u["NSPrivacyAccessedAPITypeReasons"]) for u in m["NSPrivacyAccessedAPITypes"]}
        confere(m.get("NSPrivacyTracking") is False and usos == MOTIVOS, f"{quem}: manifesto de privacidade", str(usos))
        confere("NSPrivacyCollectedDataTypes" not in m, f"{quem}: manifesto não declara dados coletados (se declarar, tem de bater com os rótulos)")
    else:
        confere(False, f"{quem}: manifesto de privacidade", "não existe")
    binario = z.read(base + info["CFBundleExecutable"])
    achados = {c for c, s in SIMBOLOS.items() if any(x in binario for x in s)}
    confere(achados <= set(MOTIVOS), f"{quem}: usa só o que o manifesto explica ({', '.join(sorted(achados)) or 'nada'})", ", ".join(sorted(achados - set(MOTIVOS))))
    confere(struct.unpack("<II", binario[:8]) == (0xfeedfacf, 0x0100000c), f"{quem}: só arm64")
    if not nome:
        usa = {k for k in info if k.endswith("UsageDescription")}
        confere(usa == PERMISSOES, "app: permissões esperadas, com localização \"Sempre\" (automação por lugar) e sem Saúde", f"a mais {sorted(usa - PERMISSOES)}, a menos {sorted(PERMISSOES - usa)}")
        confere(info.get("UIBackgroundModes") == ["audio"], "app: em segundo plano, só áudio", str(info.get("UIBackgroundModes")))
        confere(not info.get("PostHogProjectToken"), "app: medição de uso desligada")
        confere(info.get("ITSAppUsesNonExemptEncryption") is False, "app: resposta de criptografia preenchida")
        confere("CPTemplateApplicationSceneSessionRoleApplication" in info["UIApplicationSceneManifest"]["UISceneConfigurations"], "app: tela do CarPlay declarada")
        pt = plistlib.loads(z.read(base + "pt-BR.lproj/InfoPlist.strings"))
        confere("Ajustes > Voz" in pt["NSMicrophoneUsageDescription"] and "Ajustes > Voz" in pt["NSSpeechRecognitionUsageDescription"], "app: textos novos do microfone em português (#2007)")
        confere("chega a um lugar" in pt.get("NSLocationAlwaysAndWhenInUseUsageDescription", "") or "lugar salvo" in pt.get("NSLocationAlwaysAndWhenInUseUsageDescription", ""), "app: motivo da localização \"Sempre\" em português", pt.get("NSLocationAlwaysAndWhenInUseUsageDescription", "falta"))
        print(f"       iOS mínimo {info['MinimumOSVersion']}, SDK {info.get('DTSDKName')}, Xcode {info.get('DTXcode')}")
    if a.sem_assinatura:
        continue
    e = direitos(binario)
    confere(e is not None, f"{quem}: assinado")
    p = perfil(z.read(base + "embedded.mobileprovision"))
    confere("ProvisionedDevices" not in p and not p.get("ProvisionsAllDevices"), f"{quem}: perfil de loja")
    dias = (p["ExpirationDate"] - datetime.datetime.now(datetime.timezone.utc).replace(tzinfo=None)).days
    confere(dias > 0, f"{quem}: perfil vale por mais {dias} dias")
    if e:
        confere(not e.get("get-task-allow"), f"{quem}: sem modo de depuração")
        if not nome:
            confere(e.get("aps-environment") == "production", "app: avisos em produção", str(e.get("aps-environment")))
            confere(e.get(CARPLAY) is True, "app: permissão do CarPlay na assinatura")
            confere(set(e.get("com.apple.developer.associated-domains", [])) == {"webcredentials:mexerica.app", "applinks:web.mexerica.app"}, "app: domínios ligados")
confere(len(builds) == 1 and all(b.isdigit() for b in builds), "mesmo número de build em tudo", str(builds))
if a.build:
    confere(builds == {a.build}, f"build {a.build}", str(builds))
print("       build " + ", ".join(sorted(builds)))
for n in sorted(nomes):
    if n.endswith("PrivacyInfo.xcprivacy") and ".bundle/" in n:
        m = plistlib.loads(z.read(n))
        dados = [t["NSPrivacyCollectedDataType"].replace("NSPrivacyCollectedDataType", "") for t in m.get("NSPrivacyCollectedDataTypes", [])]
        print(f"       biblioteca {n.split('/')[-2]}: rastreia {m.get('NSPrivacyTracking', False)}, dados {dados or 'nenhum'}")
print(f"RESULTADO: {'certo' if not falhas else str(falhas) + ' falha(s)'}")
sys.exit(1 if falhas else 0)
