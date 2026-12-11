package uk.squaddingquads.wallpaper;

import android.content.ContentResolver;
import android.database.Cursor;
import android.net.Uri;
import android.provider.DocumentsContract;
import android.provider.DocumentsContract.Document;
import java.io.*;
import java.util.*;

final class RadioDocuments implements RadioInstaller.Files {
    private final ContentResolver resolver;
    private final Uri tree;
    private static final String[] COLUMNS = {Document.COLUMN_DOCUMENT_ID, Document.COLUMN_DISPLAY_NAME, Document.COLUMN_MIME_TYPE};
    RadioDocuments(ContentResolver resolver, Uri tree) { this.resolver = resolver; this.tree = tree; }
    private Uri uri(RadioInstaller.Item item) {
        return DocumentsContract.buildDocumentUriUsingTree(tree, item.id);
    }
    private RadioInstaller.Item row(Cursor c) {
        return new RadioInstaller.Item(c.getString(0), c.getString(1), Document.MIME_TYPE_DIR.equals(c.getString(2)));
    }
    private RadioInstaller.Item item(Uri at) throws IOException {
        if (at != null) try (Cursor c = resolver.query(at, COLUMNS, null, null, null)) {
            if (c != null && c.moveToFirst()) return row(c);
        }
        throw new IOException("The radio storage is unavailable. Reconnect in USB Storage mode.");
    }
    RadioInstaller.Item selected() throws IOException {
        return item(DocumentsContract.buildDocumentUriUsingTree(tree, DocumentsContract.getTreeDocumentId(tree)));
    }
    @Override public List<RadioInstaller.Item> children(RadioInstaller.Item dir) throws IOException {
        Uri children = DocumentsContract.buildChildDocumentsUriUsingTree(tree, dir.id);
        try (Cursor c = resolver.query(children, COLUMNS, null, null, null)) {
            if (c == null || c.getExtras().getBoolean(DocumentsContract.EXTRA_LOADING))
                throw new IOException("The phone is still loading the radio. Try again in a moment.");
            List<RadioInstaller.Item> result = new ArrayList<>();
            while (c.moveToNext()) result.add(row(c));
            return result;
        }
    }
    @Override public InputStream read(RadioInstaller.Item file) throws IOException {
        InputStream stream = resolver.openInputStream(uri(file));
        if (stream == null) throw new IOException("Could not read " + file.name);
        return stream;
    }
    @Override public void write(RadioInstaller.Item file, byte[] data) throws IOException {
        try (OutputStream stream = resolver.openOutputStream(uri(file), "wt")) {
            if (stream == null) throw new IOException("Could not write to the radio.");
            stream.write(data);
        }
    }
    @Override public RadioInstaller.Item create(RadioInstaller.Item dir, String name, boolean directory) throws IOException {
        Uri at = DocumentsContract.createDocument(resolver, uri(dir),
                directory ? Document.MIME_TYPE_DIR : "application/octet-stream", name);
        RadioInstaller.Item made = item(at);
        if (!made.name.equalsIgnoreCase(name)) {
            DocumentsContract.deleteDocument(resolver, at);
            throw new IOException("Android could not create the requested filename.");
        }
        return made;
    }
    @Override public RadioInstaller.Item rename(RadioInstaller.Item file, String name) throws IOException {
        Uri at = DocumentsContract.renameDocument(resolver, uri(file), name);
        if (at == null) throw new IOException("Android could not rename " + file.name);
        // Do not require another query between a successful rename and the caller recording the new ID.
        return new RadioInstaller.Item(DocumentsContract.getDocumentId(at), name, file.directory);
    }
    @Override public void delete(RadioInstaller.Item file) throws IOException {
        if (!DocumentsContract.deleteDocument(resolver, uri(file))) throw new IOException("Could not remove " + file.name);
    }
}
