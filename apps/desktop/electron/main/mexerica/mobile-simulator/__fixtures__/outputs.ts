// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
export const simctlDevicesJson = `{
  "devices": {
    "com.apple.CoreSimulator.SimRuntime.iOS-27-2": [
      {
        "lastBootedAt": "2026-12-18T10:11:12Z",
        "dataPath": "/tmp/CoreSimulator/Devices/8B1F6D3C-2A4E-4F70-9C11-6D2E3A4B5C6D/data",
        "dataPathSize": 123456789,
        "logPath": "/tmp/CoreSimulator/Devices/8B1F6D3C-2A4E-4F70-9C11-6D2E3A4B5C6D/data/Library/Logs/CoreSimulator",
        "udid": "8B1F6D3C-2A4E-4F70-9C11-6D2E3A4B5C6D",
        "isAvailable": true,
        "deviceTypeIdentifier": "com.apple.CoreSimulator.SimDeviceType.iPhone-17-Pro",
        "state": "Booted",
        "name": "iPhone 17 Pro"
      },
      {
        "udid": "C4D2E8F0-1B3A-4C5D-8E9F-0A1B2C3D4E5F",
        "isAvailable": true,
        "deviceTypeIdentifier": "com.apple.CoreSimulator.SimDeviceType.iPhone-17",
        "state": "Shutdown",
        "name": "iPhone 17"
      }
    ],
    "com.apple.CoreSimulator.SimRuntime.iOS-26-5": [
      {
        "udid": "A1B2C3D4-E5F6-4708-9A0B-1C2D3E4F5A6B",
        "isAvailable": false,
        "deviceTypeIdentifier": "com.apple.CoreSimulator.SimDeviceType.iPhone-15",
        "state": "Shutdown",
        "name": "iPhone 15"
      },
      {
        "udid": "F0E1D2C3-B4A5-4678-90AB-CDEF01234567",
        "isAvailable": true,
        "deviceTypeIdentifier": "com.apple.CoreSimulator.SimDeviceType.iPhone-16",
        "state": "Shutdown",
        "name": "iPhone 16"
      }
    ]
  }
}`

export const adbDevicesText = `* daemon not running; starting now at tcp:5037
* daemon started successfully
List of devices attached
emulator-5554          device product:sdk_gphone64_arm64 model:Pixel_8 device:emu64a transport_id:1
R58M12ABCDE            device product:beyond1 model:SM_G973F device:beyond1 transport_id:2
ZX1G22OFFLINE          offline usb:1-3 transport_id:3
R5CT99UNAUTH           unauthorized usb:1-4 transport_id:4`

export const avdListText = `INFO    | Storing crashdata in: /tmp/android-unknown/emu-crash.db, detection is enabled
Pixel_8_API_35
WARNING | unexpected feature flag: some_flag
Tablet_API_34`

export const wmSizeText = `Physical size: 1080x2400
Override size: 720x1600`

export const wmSizePhysicalText = `Physical size: 1080x2400`
