# Squadding Quads EdgeTX Theme Library

[Open the library](https://rcfamily772-commits.github.io/squadding-quads-overlays/edgetx-theme-studio/) · [Black Label Toolkit](../tools/)

| Theme | Release | Download |
| --- | --- | --- |
| [SQ Bear Pithead](sq-bear-pithead/) | 0.0.1 | [Universal colour-radio ZIP](downloads/SQ-Bear-Pithead-EdgeTX-v0.0.1.zip) |
| [I Love AnalOG](i-love-analog/) | 0.0.1 | [Universal colour-radio ZIP](downloads/I-Love-AnalOG-EdgeTX-v0.0.1.zip) |
| [Angry Karen](angry-karen/) | 0.0.2 | [Universal colour-radio ZIP](downloads/Angry-Karen-EdgeTX-Theme-Pack.zip) |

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
