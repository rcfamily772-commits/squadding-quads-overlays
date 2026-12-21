# SQ Redline OSD • DJI O4 with VISOR

[Preview the five fonts and download the complete ZIP](https://rcfamily772-commits.github.io/squadding-quads-overlays/osd-fonts/redline/) · [Quick start PDF](SQ-Redline-O4-Quick-Start.pdf) · [Installation and rollback](START-HERE.txt)

Each ZIP includes six Betaflight PNGs for VISOR Font Engine. Choose SD, HD or UHD with day and night variants. The five editions share the same Redline telemetry and warnings.

| Goggles menu | Arming logo | Download |
| --- | --- | --- |
| SQ01-RealWorld | Squadding Quads • FPV. Tested in the real world. | [Real World ZIP](../downloads/SQ01-RealWorld-VISOR.zip) |
| SQ02-Karen | Home of the Angry Karen | [Angry Karen ZIP](../downloads/SQ02-Karen-VISOR.zip) |
| SQ03-Anal-OG | I ♥ ANAL-OG | [Anal-OG ZIP](../downloads/SQ03-Anal-OG-VISOR.zip) |
| SQ04-TwoToFly | One stick to walk. Two to fly. | [Two to Fly ZIP](../downloads/SQ04-TwoToFly-VISOR.zip) |
| SQ05-Sheets | We don’t fly spreadsheets. | [Spreadsheets ZIP](../downloads/SQ05-Sheets-VISOR.zip) |

Extract the ZIP and merge its `fonts` folder into the root of the goggles’ microSD card. In VISOR enable **Font Engine → Auto SD discover** and the Betaflight and SQ family switches. In the DJI menu choose **Settings → Display** and select the font and matching resolution.

The Karen edition shows the face on arm. The separate analogue throttle effect is covered in the [OSD Font Lab](https://rcfamily772-commits.github.io/squadding-quads-overlays/osd-fonts/#preview).

The files have passed digital checks. Hardware testing is pending. Remove the propellers and confirm that your live video, voltage, link readings and warnings all display correctly before flying.

## Full collection

The website assembles the original 30-font-file ZIP in your browser. It includes the offline flight preview, setup notes and quick start PDF. Individual ZIPs above work without JavaScript.

SHA-256 for `SQ-Redline-O4-VISOR.zip`

```
5be5c5d69835fbf29adda48090608e043db12e04ad73c8f00077c370606fa5e5
```

The preview reads PNG records directly from the five archives. `collection.json` records their byte ranges and checksums. `collection.bin` stores the shared document records and the full ZIP directory. Keep these two files and the five ZIPs in sync when updating this release.
