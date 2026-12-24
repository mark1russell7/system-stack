---
"@mark1russell7/stack-setup": patch
---

`wingetUpdateScript` gives a PowerShell script that updates WinGet when it is older than `WINGET_LEAST_VERSION` (1.29.380). With an older WinGet, each package of the configuration file failed with `0x800706BA`, because the newest module of the resources cannot speak to its server process.
