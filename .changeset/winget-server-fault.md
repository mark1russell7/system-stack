---
"@mark1russell7/stack-setup": patch
---

`wingetServerFaults` reads the output of `winget configure`. It gives each resource that failed because the server process of WinGet did not answer (`0x800706BA`). A new try can repair this fault after the process `WINGET_SERVER` stops.
