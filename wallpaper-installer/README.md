# SQ Wallpaper Installer for Android

[Download the signed Android APK](https://github.com/rcfamily772-commits/squadding-quads-overlays/raw/refs/heads/main/wallpaper-installer/release/SQ-Wallpaper-Installer.apk)

Version 0.0.1 installs the included **Discipline** boxing wallpaper on a HelloRadioSky V12 Max. Requires Android 10 or later, USB host support and a USB data cable. The app works offline.

![Discipline wallpaper for the V12 Max](assets/discipline.png)

## Install from a phone

1. Download and open the APK on the phone. Install **SQ Wallpaper Installer** and open it.
2. Power on the V12 Max, connect its USB data port to the phone and select **USB Storage** on the radio. Android may offer to open the installer when it detects the radio.
3. On first connection, select the radio drive in Android's folder picker and tap **Use this folder**, then **Allow**. If the drive root is greyed out, open its **THEMES** folder and grant access there. The app can remember this folder for future connections. Choose **Connect & install** if the picker does not open automatically.
4. When the app can read the saved theme selection, it installs immediately. If it offers a list, tap the theme currently active on the radio. Wait for **Installed and verified** or **Already installed and verified**.
5. Eject the USB drive on the phone, unplug and restart the radio.

On subsequent connections Android can offer to launch the app, or you can leave it open while connecting the radio. It automatically checks the remembered folder when the EdgeTX USB storage device and its writable volume are available. An Android permission reset or a reformatted drive can require a new folder grant.

## If the drive is missing

Check Samsung **My Files** for **USB storage**. Select USB Storage on the powered radio, use its data port and a data-capable cable, and reconnect. This installer uses Android's mounted USB filesystem. A charging-only connection, joystick mode or a drive that Android cannot mount will not appear in the picker.

## What gets installed

The app reads the radio's saved theme name from `RADIO/radio.yml` when the drive root is shared, matches it to installed theme metadata and writes `THEMES/<theme>/background_320x240.png`. Folder-only access can require selecting the active theme from a list. The built-in default maps to `THEMES/EdgeTX/`. The wallpaper is a 320 × 240 RGB PNG.

The app writes a temporary file, checks its contents, saves any existing size-specific wallpaper under a unique `.bak` filename, and verifies the final PNG byte for byte. An identical file is left in place. To undo, remove the new size-specific PNG and rename the corresponding backup to `background_320x240.png` if one was created. If the USB cable is pulled during the rename, reconnect and retry. A backup left on the drive can also be restored manually.

## Build and test

Run `bash test.sh` with a JDK 11 or newer. It exercises theme discovery and installation on temporary storage, including incomplete writes, failed renames, rollback after failed verification, and repeat installs.

To compile, use a JDK 17 or later, Android SDK Platform 35, Android Build Tools 35.0.0 and the zip utility. Set `ANDROID_HOME`, `SQ_KEYSTORE` (path to your signing keystore), `SQ_STORE_PASS` (in the environment) and `SQ_KEY_ALIAS` (defaults to `sq-wallpaper`). Run `bash build.sh`. The signed APK is written to `release/`. Keep your signing key private. Android requires the same signing certificate for in-place updates.

The published APK passed Android signature and alignment checks. USB mounting and the end-to-end installation still need testing on a physical Samsung phone paired with a V12 Max.
