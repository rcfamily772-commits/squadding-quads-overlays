# Squadding Quads EdgeTX Theme Library

[Open the library](https://rcfamily772-commits.github.io/squadding-quads-overlays/edgetx-theme-studio/) · [Black Label Toolkit](../tools/)

| Theme | Release | Download |
| --- | --- | --- |
| [SQ WebFPV Bando](webfpv/#bando) | 0.0.1 | [Universal colour-radio ZIP](downloads/SQ-WebFPV-Bando-EdgeTX-v0.0.1.zip) |
| [SQ WebFPV Field](webfpv/#field) | 0.0.1 | [Universal colour-radio ZIP](downloads/SQ-WebFPV-Field-EdgeTX-v0.0.1.zip) |
| [SQ Sleigh Shift](sq-christmas-jumper/index.html#sleigh) | 0.0.1 | [Universal colour-radio ZIP](downloads/SQ-Sleigh-Shift-EdgeTX-v0.0.1.zip) |
| [SQ Silent Night](sq-christmas-jumper/index.html#karen) | 0.0.1 | [Universal colour-radio ZIP](downloads/SQ-Silent-Night-EdgeTX-v0.0.1.zip) |
| [SQ Woolly FPV](sq-christmas-jumper/index.html#wool) | 0.0.1 | [Universal colour-radio ZIP](downloads/SQ-Woolly-FPV-EdgeTX-v0.0.1.zip) |
| [SQ Bear Pithead](sq-bear-pithead/) | 0.0.1 | [Universal colour-radio ZIP](downloads/SQ-Bear-Pithead-EdgeTX-v0.0.1.zip) |
| [I Love AnalOG](i-love-analog/) | 0.0.1 | [Universal colour-radio ZIP](downloads/I-Love-AnalOG-EdgeTX-v0.0.1.zip) |
| [Angry Karen](angry-karen/) | 0.0.2 | [Universal colour-radio ZIP](downloads/Angry-Karen-EdgeTX-Theme-Pack.zip) |

## SQ WebFPV

[Preview both maps](webfpv/) on all five colour screen sizes. Bando pairs a sunset at the colliery with coral and plum menus. Field uses mint and gold over pine green. Each theme includes 13 interface colours, titled and text-free backgrounds, and optional startup and shutdown screens.

1. Extract the ZIP and back up the radio storage. Copy `SQBando` or `SQField` from the extracted `THEMES` folder into `/THEMES/`. Both themes can be installed together.
2. For a clear background behind widgets, copy the five PNGs from that pack’s `OPTIONAL/Clean/` folder into the corresponding theme directory. To restore the titles, copy the original backgrounds back from the ZIP.
3. For optional power artwork, back up the existing files in `/IMAGES/` and copy `splash.png` and `shutdown.png` from one pack’s `OPTIONAL/<width>x<height>/IMAGES/` directory. These files apply to the whole radio.
4. Eject and restart. Open **Radio Settings → Themes**, long-press **SQ WebFPV Bando** or **SQ WebFPV Field**, then choose **Set Active**.

The interface previews are illustrations. Both ZIPs passed the EdgeTX theme file validator. Physical radio testing is still pending.

## SQ Christmas Jumper

[Compare the three knits](sq-christmas-jumper/index.html) on a Jumper T22 or T15 at 480 × 320, or choose 320 × 240, 320 × 480 portrait, 480 × 272 or 800 × 480. Each ZIP includes all five wallpapers, matching startup and shutdown PNGs, theme selector artwork and 13 interface colours. Quick Menu colours require EdgeTX 2.12 or later.

1. Extract one ZIP and back up the radio storage. Copy the theme folder inside `THEMES` into the radio’s `/THEMES/` directory. Use `SQSleigh` for SQ Sleigh Shift, `SQSilent` for SQ Silent Night or `SQWoolly` for SQ Woolly FPV. The theme file sits one level down, for example `/THEMES/SQSleigh/theme.yml`.
2. For optional power artwork, back up any existing `/IMAGES/splash.png` and `/IMAGES/shutdown.png`. Copy only the two files from the appropriate `OPTIONAL/<width>x<height>/IMAGES/` folder to `/IMAGES/`. These are global files. Changing themes leaves them in place.
3. Eject the drive and restart the radio. In **Radio Settings → Themes**, long-press the new theme and choose **Set Active**.
4. To undo, reactivate your previous theme and remove only the new theme folder. Restore your original power images, or remove the new ones if no originals existed. Eject and restart.

The selector previews are illustrations. These Christmas themes have not been tested on physical radios.

## Angry Karen

The same `THEMES/AngryKaren` folder works across the five display sizes in the [EdgeTX theme specification](https://github.com/EdgeTX/themes/blob/main/structure.md). It contains the 13 interface colours, theme selector artwork and a native wallpaper for each size. The Quick Menu colours apply on EdgeTX 2.12 and later.

| Display | Example radio | Optional power artwork |
| --- | --- | --- |
| 320 × 240 | RadioMaster GX10 | `OPTIONAL/320x240/IMAGES/` |
| 320 × 480 (portrait) | FlySky NV14 | `OPTIONAL/320x480/IMAGES/` |
| 480 × 272 | RadioMaster TX16S Mk II | `OPTIONAL/480x272/IMAGES/` |
| 480 × 320 | Jumper T22 | `OPTIONAL/480x320/IMAGES/` |
| 800 × 480 | RadioMaster TX16S Mk3 | `OPTIONAL/800x480/IMAGES/` |

See [EdgeTX radio display mappings](https://github.com/EdgeTX/edgetx-sdcard/blob/master/sdcard.json) to identify another model.

### Install

1. Extract the ZIP. On the radio storage volume that contains `RADIO` and `MODELS`, copy the extracted `AngryKaren` folder into `THEMES`. The installed path is `/THEMES/AngryKaren/theme.yml`.
2. Eject the drive and restart the radio. Open **Radio Settings → Themes**, long-press **Angry Karen** and choose **Set Active**.
3. For optional startup and shutdown art, back up any existing `/IMAGES/splash.png` and `/IMAGES/shutdown.png`, then copy the corresponding pair for your screen size into `/IMAGES/`. The ZIP also includes optional model pictures.

The theme page includes a native wallpaper and a home-screen capture at each size. The EdgeTX 2.12.6 simulators for the FlySky PA01, FlySky NV14, RadioMaster TX16S, Jumper T22 and RadioMaster TX16S Mk3 rendered the theme with its full palette. The interface gallery uses the original EdgeTX 2.12.2 T22 captures.

### Preview locally

Run `python3 -m http.server 8000` from the repository root and visit `http://localhost:8000/edgetx-theme-studio/`.
