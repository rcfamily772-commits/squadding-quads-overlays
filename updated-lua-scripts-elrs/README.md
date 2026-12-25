# Updated Lua Scripts ELRS

[Preview all five menus and see how to install them](https://rcfamily772-commits.github.io/squadding-quads-overlays/updated-lua-scripts-elrs/)

> [!CAUTION]
> **Test it before you send it!** These scripts change real transmitter settings. Remove the props, disarm and test on the bench. Check binding, controls, failsafe and range on the ground before you fly. Never change settings in flight.
>
> **Use at your own risk.** To the fullest extent permitted by law, Squadding Quads provides these scripts **without warranty** and **accepts no liability** for loss, damage or injury arising from their use.

## SQ ExpressLRS v0.1.3

[Download all five scripts and the artwork](https://rcfamily772-commits.github.io/squadding-quads-overlays/updated-lua-scripts-elrs/SQ-ExpressLRS-v0.1.3-TOOLS.zip) · [Grand Theft FPV only](SQ-Grand-Theft-FPV-v0.1.3-TOOLS.zip) · [Wild West only](SQ-Wild-West-v0.1.3-TOOLS.zip) · [SHA-256](SHA256SUMS.txt)

This independent bench beta targets EdgeTX 2.12.1 or later in the 2.12 series, or EdgeTX 3.x, with ExpressLRS TX 3.5.4+ and CRSF. Tests used simulated hardware. Verify operation on your own radio.

Back up your radio and keep the official ExpressLRS tool. Extract the contents of the ZIP directly into `/SCRIPTS/TOOLS/`. Keep the entire `SQART` folder alongside the Lua files. Safely eject, unplug and restart the radio, then open **SYS → Tools**.

| Tools menu | Source |
| --- | --- |
| SQ Angry Karen | [ELKaren.lua](TOOLS/ELKaren.lua) |
| SQ Black Label | [ELBlack.lua](TOOLS/ELBlack.lua) |
| SQ Full on Wild | [ELWild.lua](TOOLS/ELWild.lua) |
| SQ Wild West | [ELWest.lua](TOOLS/ELWest.lua) |
| SQ GrandTheftFPV | [ELVice.lua](TOOLS/ELVice.lua) |

**Grand Theft FPV** features an original GTA VI-inspired sunset chase. The getaway driver says [“Bind the drone. We’ve got company.”](TOOLS/SQART/vice.wav) at the TX Bind prompt. Omit `vice.wav` for silent operation. This is an independent fan design.

**Wild West** plays [“Go ahead. Bind the drone. Make my day.”](TOOLS/SQART/west.wav) when you open the TX Bind prompt. You must confirm separately to send a command. Omit `west.wav` for silent operation.

Already running a previous version? Choose the [Grand Theft FPV](TOOLS/SQART/VICE.txt) or [Wild West](TOOLS/SQART/WEST.txt) add-on and merge the `SQART` folders to keep existing artwork. Each add-on includes one launcher and one design. Install the full package to get five-way theme switching from every launcher.

Each file opens in the named design. Select **Theme** to change the look for the current session. The artwork covers 320 × 240, 320 × 480, 480 × 272, 480 × 320 and 800 × 480 screens.

[Installation and bench checks](TOOLS/SQART/INSTALL.txt) · [Release notes and attribution](TOOLS/SQART/NOTES.txt) · [GPL-3.0 licence](TOOLS/SQART/LICENSE.txt)

Squadding Quads developed the interface and artwork. The scripts include code adapted from [ExpressLRS/Lua v1.2.0](https://github.com/ExpressLRS/Lua/tree/v1.2.0) by the ExpressLRS contributors.

## Host checks

Run from this directory with Lua 5.3 or 5.4 and the full source tree.

```sh
SQ_REAL_ART=1 lua tests/bench.lua TOOLS/*.lua
```

The [test harness](tests/bench.lua) simulates EdgeTX and CRSF. It checks PNG headers, controls, field reads and writes, Bind, audio triggers and lockouts. Keep the tests on the computer. Only the contents of a release ZIP belong on the radio.
