"""Check that all standalone scripts share the same signal logic and build the SD card ZIPs."""
from pathlib import Path
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED

ROOT = Path(__file__).resolve().parent
COLOUR = "320x240, 480x272, 480x320, 320x480 and 800x480"
MONO = "128x64 (Boxer, Pocket) and 212x64"
editions = [
    ("Colour", "SQFind.lua", "SQ Quad Finder", COLOUR, "1.5"),
    ("Mono", "SQMono.lua", "SQ Finder Mono", MONO, "1.5"),
    ("Angry Karen Colour", "SQKaren.lua", "SQ Angry Karen", COLOUR, "1.5"),
    ("Angry Karen Mono", "SQKMono.lua", "SQ Karen Mono", MONO, "1.5"),
]

def build():
    guide = (ROOT / "README.md").read_text(encoding="utf8").split("## Walking a search")[1].split("## What changed")[0]
    guide = guide.replace("**", "").replace(chr(96), "").replace("### ", "")
    shared = None
    for edition, filename, tool, displays, version in editions:
        path = "SCRIPTS/TOOLS/" + filename
        source = (ROOT / path).read_bytes()
        code = source.decode("utf8")
        assert "v" + version in code and f"TNS|{tool}|TNE" in code
        engine = code[code.index("local STEP"):code.index("-- End of shared telemetry")]
        if shared is not None and engine != shared:
            raise ValueError(f"Telemetry code has diverged in {filename}")
        shared = engine
        karen = edition.startswith("Angry Karen")
        extra = """
ANGRY KAREN
Keep your standard finder installed if you like. Select the Karen tool in SYS.
The jokes change with signal status. GPS turns get their own Karen prompts.
Read the status and dBm for guidance. Karen's chase is fictional. Walk carefully.
""" if karen else ""
        notes = f"""SQUADDING QUADS  /  QUAD FINDER  /  {edition} v{version}
{displays}
https://rcfamily772-commits.github.io/squadding-quads-overlays/quad-finder/{'?edition=karen' if karen else ''}
{extra}
INSTALL
1. Copy {filename} into /SCRIPTS/TOOLS/ on your radio SD card.
   Replace any previous copy of {filename}. Leave other scripts in place.
   Reopen the tool and check for v{version} on the Info screen.
2. Target EdgeTX 2.11+ with Lua and ExpressLRS telemetry.
   With props removed and the receiver powered, open Model > Telemetry.
   Discover sensors and check for TRSS, 1RSS or 2RSS. If you have quad GPS,
   check for GPS and Sats as well. Stop discovery before opening the tool.
3. Disarm before launching SYS > Tools > {tool}.
   Turn the wheel or use +/- to highlight a command. Press Enter to confirm.
   Press RTN or Exit to go back. Colour touchscreens also support taps.
4. Try a short walk with the model visible. Confirm changing readings, loss of
   guidance when the receiver powers down and fresh readings on reconnection.
   Monitor battery and VTX temperature. The tool leaves VTX power unchanged.
   One-time tools may pause other Lua scripts. Keep the quad disarmed.

WALKING A SEARCH{guide}
Concept credit to KrakenFPVRC for Kraken Finder.
Software replay tested. Physical radio and field tests pending.
"""
        destination = ROOT / f"SQ-Quad-Finder-{edition.replace(' ', '-')}-v{version}.zip"
        with ZipFile(destination, "w") as archive:
            for name, data in [(path,source),("QUICK-START.txt",notes.encode("utf8"))]:
                entry = ZipInfo(name,(2026,12,16,0,0,0))
                entry.external_attr = 0o100644 << 16
                archive.writestr(entry,data,compress_type=ZIP_DEFLATED)
        with ZipFile(destination) as archive:
            assert archive.testzip() is None and archive.read(path)==source
        print(destination.name, destination.stat().st_size, "bytes")

if __name__ == "__main__":
    build()
