# Squadding Quads EdgeTX Theme Studio

[Open the studio](https://rcfamily772-commits.github.io/squadding-quads-overlays/edgetx-theme-studio/) · [Browse the toolkit](https://rcfamily772-commits.github.io/squadding-quads-overlays/tools/)

## v0.0.1 · Angry Karen

“An official noise complaint from the flying field.”

[Download the Angry Karen theme pack](downloads/Angry-Karen-EdgeTX-Theme-Pack.zip). The ZIP includes all 13 EdgeTX interface colours, five colour-screen wallpaper sizes, optional Jumper T22 startup and shutdown artwork, and model pictures for the SpeedyBee Mario 5 White, TBS Chupito and GEPRC TinyGO 2. The four radio screenshots were captured in the EdgeTX 2.12.2 Jumper T22 simulator.

### Install on a Jumper T22

1. Extract the ZIP. Power on the T22, connect a USB data cable and choose **USB Storage**.
2. On the drive containing `RADIO` and `MODELS`, copy `THEMES/AngryKaren` into the existing `THEMES` directory. The resulting file path should be `/THEMES/AngryKaren/theme.yml`.
3. Eject the drive, disconnect the cable and restart. Hold **SYS**, open **Themes**, long-press **Angry Karen** and choose **Set Active**.

The included `START-HERE.txt` covers the optional images, the home screen layout and switching back to your previous theme.

### Run the studio

Serve this directory with any static web server. For a local preview, run `python3 -m http.server 8000` here and open `http://localhost:8000/`. GitHub Pages can serve the same files directly from the root of the default branch.

The gallery uses the original simulator screenshots. Each preview also opens as a standalone image when JavaScript is disabled.

**Release archive SHA-256**

```text
38ecb8fa0c9788304d772713f69a9a22c236e2c63305f770bd78c27a608e8ce8
```
