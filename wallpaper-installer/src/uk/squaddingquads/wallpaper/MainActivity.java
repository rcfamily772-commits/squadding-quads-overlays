package uk.squaddingquads.wallpaper;

import android.app.*;
import android.os.*;
import android.os.storage.*;
import android.content.*;
import android.graphics.*;
import android.hardware.usb.*;
import android.net.Uri;
import android.provider.DocumentsContract;
import android.view.*;
import android.widget.*;
import java.io.*;
import java.util.*;
import java.util.concurrent.Executors;
import java.util.concurrent.ExecutorService;

public final class MainActivity extends Activity {
    private static final int PICK = 17;
    private static final int INK = 0xff171613, PAPER = 0xfff5e9d3, MUTED = 0xffc6baaa, ACCENT = 0xffe9b893;
    // Serializes transactions even if Android recreates the activity mid-transfer.
    private static final ExecutorService WORK = Executors.newSingleThreadExecutor();
    private final Handler handler = new Handler(Looper.getMainLooper());
    private TextView status;
    private Button action, change;
    private boolean busy, waitingForPick, handled, wasAttached;
    private byte[] png;
    private final Runnable watch = new Runnable() {
        @Override public void run() {
            boolean attached = false;
            UsbManager usb = getSystemService(UsbManager.class);
            for (UsbDevice d : usb.getDeviceList().values())
                if (d.getVendorId() == 0x0483 && d.getProductId() == 0x5720) attached = true;
            if (!attached && wasAttached) {
                handled = false;
                if (!busy && !waitingForPick) status.setText("Radio disconnected. Ready for the next connection.");
            }
            wasAttached = attached;
            if (attached && !busy && !handled && !waitingForPick && !mountedVolumes().isEmpty()) {
                handled = true;
                begin();
            }
            handler.postDelayed(this, 1250);
        }
    };

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        if (state != null) {
            waitingForPick = state.getBoolean("picker");
            handled = state.getBoolean("handled");
        }
        try (InputStream in = getAssets().open("discipline.png"); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            byte[] buf = new byte[8192]; int n;
            while ((n = in.read(buf)) != -1) out.write(buf, 0, n);
            png = out.toByteArray();
        } catch (IOException e) { throw new IllegalStateException(e); }
        ScrollView scroll = new ScrollView(this);
        scroll.setFillViewport(true); scroll.setBackgroundColor(INK);
        scroll.setOnApplyWindowInsetsListener((v, insets) -> {
            v.setPadding(insets.getSystemWindowInsetLeft(), insets.getSystemWindowInsetTop(),
                    insets.getSystemWindowInsetRight(), insets.getSystemWindowInsetBottom());
            return insets;
        });
        LinearLayout body = new LinearLayout(this);
        body.setOrientation(LinearLayout.VERTICAL); body.setPadding(dp(24),dp(20),dp(24),dp(24));
        scroll.addView(body); setContentView(scroll);
        text(body, "SQUADDING QUADS", 14, ACCENT, true);
        text(body, "V12 Max wallpaper", 32, PAPER, true);
        ImageView art = new ImageView(this);
        art.setImageBitmap(BitmapFactory.decodeByteArray(png, 0, png.length));
        art.setAdjustViewBounds(true); art.setScaleType(ImageView.ScaleType.FIT_CENTER);
        art.setContentDescription("Boxer leaning on the ropes. Discipline.");
        LinearLayout.LayoutParams image = new LinearLayout.LayoutParams(-1, -2);
        image.setMargins(0, dp(16), 0, dp(16)); body.addView(art, image);
        text(body, "Connect the radio", 22, PAPER, true);
        text(body, "Power on your V12 Max. Connect it with a USB-C data cable and select USB Storage on the radio.", 17, MUTED, false);
        action = new Button(this); action.setText("Connect & install"); body.addView(action);
        action.setOnClickListener(v -> {handled = true; begin();});
        change = new Button(this, null, android.R.attr.borderlessButtonStyle); change.setText("Choose radio folder"); change.setTextColor(ACCENT); body.addView(change);
        change.setOnClickListener(v -> {handled = true; pick();});
        status = text(body, "Waiting for the radio. On first use, Android will ask you to allow access to its drive or THEMES folder.", 16, PAPER, false);
        status.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        if (state != null && state.getString("status") != null) status.setText(state.getString("status"));
    }
    private int dp(int n) { return Math.round(n * getResources().getDisplayMetrics().density); }
    private TextView text(LinearLayout row, String s, int sp, int color, boolean bold) {
        TextView t = new TextView(this); t.setText(s); t.setTextSize(sp); t.setTextColor(color);
        if (bold) t.setTypeface(Typeface.DEFAULT, Typeface.BOLD);
        t.setPadding(0,dp(3),0,dp(6)); row.addView(t); return t;
    }
    @Override public void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out); out.putBoolean("picker", waitingForPick);
        out.putBoolean("handled", handled && !busy); out.putString("status", busy ? "Reconnect to check the wallpaper." : status.getText().toString());
    }
    @Override public void onResume() { super.onResume(); handler.post(watch); }
    @Override public void onPause() { handler.removeCallbacks(watch); super.onPause(); }
    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent); setIntent(intent);
        if (!busy && !waitingForPick) handled = false;
    }
    private List<StorageVolume> mountedVolumes() {
        List<StorageVolume> result = new ArrayList<>();
        for (StorageVolume v : getSystemService(StorageManager.class).getStorageVolumes())
            if (!v.isPrimary() && v.isRemovable() && Environment.MEDIA_MOUNTED.equals(v.getState())) result.add(v);
        return result;
    }
    private String volumeId(Uri tree) {
        if (!"com.android.externalstorage.documents".equals(tree.getAuthority()) || !DocumentsContract.isTreeUri(tree)) return "";
        String[] parts = DocumentsContract.getTreeDocumentId(tree).split(":", 2);
        if (parts.length != 2 || !(parts[1].isEmpty() || parts[1].equalsIgnoreCase("THEMES"))) return "";
        for (StorageVolume v : mountedVolumes())
            if (parts[0].equalsIgnoreCase(v.getUuid())) return parts[0];
        return "";
    }
    private void begin() {
        String saved = getPreferences(0).getString("tree", null);
        if (saved != null) {
            Uri u = Uri.parse(saved);
            if (!volumeId(u).isEmpty()) {
                for (UriPermission p : getContentResolver().getPersistedUriPermissions())
                    if (p.getUri().equals(u) && p.isReadPermission() && p.isWritePermission()) { inspect(u); return; }
            }
        }
        pick();
    }
    private void pick() {
        if (waitingForPick || busy) return;
        List<StorageVolume> vols = mountedVolumes();
        if (vols.isEmpty()) {
            status.setText("Android hasn’t mounted a writable radio drive. Select USB Storage on the radio and check My Files for USB storage. If it’s missing, reconnect using the data port and a data-capable cable, then tap Connect & install.");
            return;
        }
        Intent request = vols.size() == 1 ? vols.get(0).createOpenDocumentTreeIntent() : new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
        request.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION |
                Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION | Intent.FLAG_GRANT_PREFIX_URI_PERMISSION);
        status.setText("Choose the radio drive and tap Use this folder. If the drive root is greyed out, open THEMES and select that folder.");
        try { waitingForPick = true; startActivityForResult(request, PICK); }
        catch (ActivityNotFoundException e) { waitingForPick = false; status.setText("Android’s system file picker is unavailable."); }
    }
    @Override protected void onActivityResult(int code, int result, Intent data) {
        super.onActivityResult(code, result, data);
        if (code != PICK) return;
        waitingForPick = false;
        if (result != RESULT_OK || data == null || data.getData() == null) {
            status.setText("Folder access cancelled. Tap Connect & install when ready."); return;
        }
        Uri uri = data.getData();
        if (volumeId(uri).isEmpty()) {
            status.setText("Select the connected radio’s USB storage, at the drive root or its top-level THEMES folder."); return;
        }
        inspect(uri);
    }
    private void setBusy(boolean value) {
        busy = value; action.setEnabled(!value); change.setEnabled(!value);
    }
    private void remember(Uri uri) {
        int flags = Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION;
        try {
            getContentResolver().takePersistableUriPermission(uri, flags);
            String old = getPreferences(0).getString("tree", null);
            getPreferences(0).edit().putString("tree", uri.toString()).apply();
            if (old != null && !old.equals(uri.toString())) getContentResolver().releasePersistableUriPermission(Uri.parse(old), flags);
        } catch (SecurityException ignored) { /* The current picker grant can still be used. */ }
    }
    private void inspect(Uri uri) {
        setBusy(true); status.setText("Finding the wallpaper folder…");
        WORK.execute(() -> {
            try {
                RadioDocuments docs = new RadioDocuments(getContentResolver(), uri);
                RadioInstaller installer = new RadioInstaller(docs);
                installer.inspect(docs.selected(), DocumentsContract.getTreeDocumentId(uri).endsWith(":"));
                runOnUiThread(() -> {
                    if (isDestroyed() || isFinishing()) return;
                    remember(uri);
                    if (installer.active != null) { install(installer, installer.active); return; }
                    String[] names = new String[installer.choices.size()];
                    for (int i=0; i<names.length; i++) names[i]=installer.choices.get(i).toString();
                    new AlertDialog.Builder(this).setTitle("Which theme is active on your radio?")
                        .setItems(names, (dialog, index) -> install(installer, installer.choices.get(index)))
                        .setNegativeButton("Cancel", (dialog, which) -> cancelled())
                        .setOnCancelListener(dialog -> cancelled()).show();
                });
            } catch (Exception e) { fail(e); }
        });
    }
    private void cancelled() { setBusy(false); status.setText("Installation cancelled."); }
    private void install(RadioInstaller installer, RadioInstaller.Theme theme) {
        status.setText("Installing into " + theme + "…");
        WORK.execute(() -> {
            try {
                String result = installer.install(theme, png);
                runOnUiThread(() -> {
                    if (isDestroyed() || isFinishing()) return;
                    setBusy(false); status.setText(result + "\nEject the radio in Android, unplug it, then restart EdgeTX.");
                });
            } catch (Exception e) { fail(e); }
        });
    }
    private void fail(Exception e) {
        runOnUiThread(() -> {
            if (isDestroyed() || isFinishing()) return;
            setBusy(false); String msg = e.getMessage();
            status.setText("Installation incomplete. " + (msg == null ? "Reconnect the radio and choose its folder again." : msg));
        });
    }
}
