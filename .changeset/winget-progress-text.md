---
"@mark1russell7/stack-setup": patch
---

The configuration file of WinGet keeps the progress text of `fnm` and `npm` out of the error stream. WinGet read that text as a fault: the unit failed, although Node.js was installed, and the units after it did not start. A real fault now shows the text of the program with its exit code.
