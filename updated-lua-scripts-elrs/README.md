# Updated Lua Scripts ELRS

[Preview all three menus and see how to install them](https://rcfamily772-commits.github.io/squadding-quads-overlays/updated-lua-scripts-elrs/)

> [!CAUTION]
> **Test it before you send it!** These scripts change real transmitter settings. Remove the props, disarm and test on the bench. Check binding, controls, failsafe and range on the ground before you fly. Never change settings in flight.
>
> **Use at your own risk.** To the fullest extent permitted by law, Squadding Quads provides these scripts **without warranty** and **accepts no liability** for loss, damage or injury arising from their use.

## SQ ExpressLRS v0.1.1

[Download all three scripts and the artwork](https://rcfamily772-commits.github.io/squadding-quads-overlays/updated-lua-scripts-elrs/SQ-ExpressLRS-v0.1.1-TOOLS.zip) · [SHA-256](SHA256SUMS.txt)

This independent bench beta targets EdgeTX 2.12.1 or later in the 2.12 series, or EdgeTX 3.x, with ExpressLRS TX 3.5.4+ and CRSF. Tests used simulated hardware. Verify operation on your own radio.

Back up your radio and keep the official ExpressLRS tool. Extract the contents of the ZIP directly into `/SCRIPTS/TOOLS/`. Keep the entire `SQART` folder alongside the three files. Safely eject, unplug and restart the radio, then open **SYS → Tools**.

| Tools menu | Source |
| --- | --- |
| SQ Angry Karen | [ELKaren.lua](TOOLS/ELKaren.lua) |
| SQ Black Label | [ELBlack.lua](TOOLS/ELBlack.lua) |
| SQ Full on Wild | [ELWild.lua](TOOLS/ELWild.lua) |

Each file opens in the named design. Select **Theme** to change the look for the current session. The artwork covers 320 × 240, 320 × 480, 480 × 272, 480 × 320 and 800 × 480 screens.

[Installation and bench checks](TOOLS/SQART/INSTALL.txt) · [Release notes and attribution](TOOLS/SQART/NOTES.txt) · [GPL-3.0 licence](TOOLS/SQART/LICENSE.txt)

Squadding Quads developed the interface and artwork. The scripts include code adapted from [ExpressLRS/Lua v1.2.0](https://github.com/ExpressLRS/Lua/tree/v1.2.0) by the ExpressLRS contributors.
