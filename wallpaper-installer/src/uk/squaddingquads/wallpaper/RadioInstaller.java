package uk.squaddingquads.wallpaper;

import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.*;

/** Uses document IDs throughout. A provider may change the ID on every rename. */
final class RadioInstaller {
    static final String TARGET = "background_320x240.png";
    static final class Item {
        final String id, name;
        final boolean directory;
        Item(String id, String name, boolean directory) {
            this.id = id; this.name = name; this.directory = directory;
        }
    }
    interface Files {
        List<Item> children(Item dir) throws IOException;
        InputStream read(Item file) throws IOException;
        void write(Item file, byte[] bytes) throws IOException;
        Item create(Item dir, String name, boolean directory) throws IOException;
        Item rename(Item item, String to) throws IOException;
        void delete(Item item) throws IOException;
    }
    static final class Theme {
        final String folder, label;
        Theme(String folder, String label) { this.folder = folder; this.label = label; }
        @Override public String toString() {
            return folder.equals(label) ? label : label + " (" + folder + ")";
        }
    }
    final Files fs;
    Item themes;
    final List<Theme> choices = new ArrayList<>();
    Theme active;
    RadioInstaller(Files fs) { this.fs = fs; }

    static Item find(List<Item> items, String name, boolean directory) {
        for (Item item : items)
            if (item.directory == directory && item.name.equalsIgnoreCase(name)) return item;
        return null;
    }
    /** Only the scalar names and short display strings used by EdgeTX are read. */
    String scalar(Item file, String key) throws IOException {
        if (file == null) return null;
        try (BufferedReader in = new BufferedReader(new InputStreamReader(fs.read(file), StandardCharsets.UTF_8))) {
            String line;
            for (int n = 0; n < 4096 && (line = in.readLine()) != null; n++) {
                line = line.trim();
                if (!line.startsWith(key + ":")) continue;
                String s = line.substring(key.length() + 1).trim();
                if (s.length() >= 2 && (s.startsWith("\"") && s.endsWith("\"") || s.startsWith("'") && s.endsWith("'")))
                    s = s.substring(1, s.length()-1);
                return s;
            }
        }
        return null;
    }

    void inspect(Item selected, boolean volumeRoot) throws IOException {
        choices.clear(); active = null;
        List<Item> list = fs.children(selected);
        String name = null;
        boolean hasRadioSettings = false;
        if (volumeRoot) {
            Item radio = find(list, "RADIO", true);
            themes = find(list, "THEMES", true);
            if (radio == null || themes == null)
                throw new IOException("Choose the mounted EdgeTX drive containing RADIO and THEMES, or select its THEMES folder.");
            Item settings = find(fs.children(radio), "radio.yml", false);
            hasRadioSettings = settings != null;
            name = scalar(settings, "selectedTheme");
            list = fs.children(themes);
        } else {
            if (!selected.name.equalsIgnoreCase("THEMES"))
                throw new IOException("Select the radio drive or its top-level THEMES folder.");
            themes = selected;
        }
        boolean recognized = find(list, "EdgeTX", true) != null;
        choices.add(new Theme("EdgeTX", "EdgeTX Default"));
        for (Item folder : list) {
            if (!folder.directory || folder.name.equalsIgnoreCase("EdgeTX")) continue;
            Item config = find(fs.children(folder), "theme.yml", false);
            if (config == null) continue;
            recognized = true;
            String label = scalar(config, "name");
            choices.add(new Theme(folder.name, label == null || label.isEmpty() ? folder.name : label));
        }
        if (!volumeRoot && !recognized)
            throw new IOException("No EdgeTX themes found here. Select the radio drive itself.");
        // Older cards can keep their choice in this plain text file until EdgeTX migrates it.
        if (volumeRoot && (name == null || name.isEmpty())) {
            Item legacy = find(list, "selectedtheme.txt", false);
            if (legacy != null) {
                try (BufferedReader reader = new BufferedReader(new InputStreamReader(fs.read(legacy), StandardCharsets.UTF_8))) {
                    name = reader.readLine();
                }
            }
        }
        if (hasRadioSettings && (name == null || name.isEmpty())) name = "EdgeTX Default";
        if (name != null) {
            for (Theme t : choices) {
                String legacyPath = "/THEMES/" + t.folder + (t.folder.equals("EdgeTX") ? "/" : "/theme.yml");
                if (!t.label.equalsIgnoreCase(name.trim()) && !legacyPath.equalsIgnoreCase(name.trim())) continue;
                if (active != null) { active = null; break; }
                active = t;
            }
        }
        if (active == null && choices.size() == 1) active = choices.get(0);
    }

    boolean identical(Item file, byte[] expected) throws IOException {
        if (file == null) return false;
        try (InputStream in = fs.read(file)) {
            byte[] buf = new byte[8192]; int count, pos = 0;
            while ((count = in.read(buf)) != -1) {
                if (count > expected.length - pos) return false;
                for (int i=0; i<count; i++) if (buf[i] != expected[pos+i]) return false;
                pos += count;
            }
            return pos == expected.length;
        }
    }

    String install(Theme theme, byte[] png) throws IOException {
        Item dir = find(fs.children(themes), theme.folder, true);
        if (dir == null) {
            if (!theme.folder.equals("EdgeTX")) throw new IOException("The selected theme has moved. Reconnect the radio.");
            dir = fs.create(themes, theme.folder, true);
        }
        Item original = find(fs.children(dir), TARGET, false);
        String path = "THEMES/" + dir.name + "/" + TARGET;
        if (identical(original, png)) return "Already installed and verified.\n" + path;
        String token = UUID.randomUUID().toString().substring(0, 12);
        Item stage = fs.create(dir, "sq-v12-" + token + ".tmp", false);
        Item backup = null;
        Item promoted = null;
        try {
            fs.write(stage, png);
            if (!identical(stage, png)) throw new IOException("The radio did not return the complete staged image.");
            if (original != null) backup = fs.rename(original, "sq-v12-" + token + ".bak");
            promoted = fs.rename(stage, TARGET);
            stage = null;
            Item onDisk = find(fs.children(dir), TARGET, false);
            if (!identical(onDisk, png)) throw new IOException("The installed file failed verification.");
            return "Installed and verified.\n" + path +
                (backup == null ? "" : "\nPrevious wallpaper saved beside it as " + backup.name);
        } catch (IOException | RuntimeException failure) {
            try {
                if (promoted != null) fs.delete(promoted);
                if (backup != null) fs.rename(backup, TARGET);
            } catch (IOException | RuntimeException recovery) {
                throw new IOException("Reconnect and retry." + (backup == null ? "" :
                    " The previous wallpaper was saved as " + backup.name + " in " + theme.folder + "."), failure);
            }
            throw failure;
        } finally {
            if (stage != null) try { fs.delete(stage); } catch (IOException | RuntimeException ignored) { }
        }
    }
}
