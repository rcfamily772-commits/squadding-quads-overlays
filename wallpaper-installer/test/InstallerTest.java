package uk.squaddingquads.wallpaper;

import java.io.*;
import java.nio.file.*;
import java.util.*;
import java.util.stream.*;

public final class InstallerTest {
    static final class Disk implements RadioInstaller.Files {
        boolean rejectPromotion, truncateStage, corruptFinal;
        RadioInstaller.Item item(Path p) {
            return new RadioInstaller.Item(p.toString(), p.getFileName().toString(), Files.isDirectory(p));
        }
        Path p(RadioInstaller.Item i) { return Paths.get(i.id); }
        public List<RadioInstaller.Item> children(RadioInstaller.Item dir) throws IOException {
            try (Stream<Path> paths = Files.list(p(dir))) { return paths.map(this::item).collect(Collectors.toList()); }
        }
        public InputStream read(RadioInstaller.Item file) throws IOException { return Files.newInputStream(p(file)); }
        public void write(RadioInstaller.Item file, byte[] bytes) throws IOException {
            Files.write(p(file), truncateStage ? new byte[1] : bytes);
        }
        public RadioInstaller.Item create(RadioInstaller.Item dir, String name, boolean directory) throws IOException {
            Path dest = p(dir).resolve(name);
            return item(directory ? Files.createDirectory(dest) : Files.createFile(dest));
        }
        public RadioInstaller.Item rename(RadioInstaller.Item f, String to) throws IOException {
            boolean promote = f.name.endsWith(".tmp") && to.equals(RadioInstaller.TARGET);
            if (promote && rejectPromotion) throw new IOException("injected rename failure");
            Path dest = Files.move(p(f), p(f).resolveSibling(to));
            if (promote && corruptFinal) Files.write(dest, new byte[]{88});
            return item(dest);
        }
        public void delete(RadioInstaller.Item i) throws IOException { Files.delete(p(i)); }
    }
    static void check(boolean v) { if (!v) throw new AssertionError(); }
    interface Attempt { void run() throws IOException; }
    static void fails(Attempt fun) throws IOException {
        try { fun.run(); } catch (IOException expected) { return; }
        throw new AssertionError("expected failure");
    }
    public static void main(String[] args) throws Exception {
        Path root = Paths.get(args[0]);
        Disk disk = new Disk();
        RadioInstaller radio = new RadioInstaller(disk);
        fails(() -> radio.inspect(disk.item(root), true));
        Path settings = Files.createDirectory(root.resolve("RADIO")).resolve("radio.yml");
        Path themes = Files.createDirectory(root.resolve("THEMES"));
        Path custom = Files.createDirectory(themes.resolve("SQBox"));
        Files.writeString(custom.resolve("theme.yml"), "summary:\n   name: 'SQ Custom'\ncolors:\n");
        Files.writeString(settings, "selectedTheme: \"SQ Custom\"\n");
        radio.inspect(disk.item(root), true);
        check(radio.active.folder.equals("SQBox"));
        byte[] png = Files.readAllBytes(Paths.get(args[1]));
        Path generic = custom.resolve("background.png");
        byte[] old = {21, 37, 44};
        Files.write(generic, old);
        radio.install(radio.active,png);
        Path target = custom.resolve(RadioInstaller.TARGET);
        check(Arrays.equals(Files.readAllBytes(target),png));
        check(Arrays.equals(Files.readAllBytes(generic),old));
        check(radio.install(radio.active,png).startsWith("Already"));
        Files.write(target, old);
        disk.truncateStage=true;
        fails(() -> radio.install(radio.active,png));
        check(Arrays.equals(Files.readAllBytes(target),old));
        disk.truncateStage=false; disk.rejectPromotion=true;
        fails(() -> radio.install(radio.active,png));
        check(Arrays.equals(Files.readAllBytes(target),old));
        disk.rejectPromotion=false; disk.corruptFinal=true;
        fails(() -> radio.install(radio.active,png));
        check(Arrays.equals(Files.readAllBytes(target),old));
        disk.corruptFinal=false; radio.install(radio.active,png);
        List<RadioInstaller.Item> files = disk.children(disk.item(custom));
        check(files.stream().noneMatch(x -> x.name.endsWith(".tmp")));
        RadioInstaller.Item backup = files.stream().filter(x -> x.name.endsWith(".bak")).findFirst().get();
        check(Arrays.equals(Files.readAllBytes(disk.p(backup)),old));
        Files.writeString(settings,"selectedTheme: \"\"\n");
        Files.writeString(themes.resolve("selectedtheme.txt"),"/THEMES/SQBox/theme.yml");
        radio.inspect(disk.item(root),true);
        check(radio.active.folder.equals("SQBox"));
        Files.delete(themes.resolve("selectedtheme.txt"));
        radio.inspect(disk.item(root),true);
        check(radio.active.folder.equals("EdgeTX"));
        radio.install(radio.active,png);
        check(Files.isRegularFile(themes.resolve("EdgeTX").resolve(RadioInstaller.TARGET)));
        radio.inspect(disk.item(themes),false);
        check(radio.active == null && radio.choices.size()==2);
        fails(() -> radio.inspect(disk.item(custom),false));
        Files.writeString(settings,"selectedTheme: Unknown\n");
        radio.inspect(disk.item(root),true);
        check(radio.active == null);
        System.out.println("Passed theme detection, folder validation, first install, retry, backup, partial write, failed rename and readback rollback.");
    }
}
