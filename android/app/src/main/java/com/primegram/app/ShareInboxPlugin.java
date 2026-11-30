package com.primegram.app;

import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ContentResolver;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.provider.OpenableColumns;
import android.util.Base64;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.ArrayList;

/**
 * Sharing between Primegram and other apps: what is shared to Primegram waits here until the web app collects it,
 * and a video picked in New Post can be handed to Aurora Studio.
 */
@CapacitorPlugin(name = "ShareInbox")
public class ShareInboxPlugin extends Plugin {
    private static final String STUDIO = "ke.co.primegramx.studio";
    private static final long MAX_BYTES = 500L * 1024 * 1024;

    private static Intent pending;
    private File staged;

    /** Keeps a share intent for the web app. Returns false for every other kind of intent. */
    static synchronized boolean offer(Intent i) {
        if (i == null) return false;
        String action = i.getAction();
        if (!Intent.ACTION_SEND.equals(action) && !Intent.ACTION_SEND_MULTIPLE.equals(action)) return false;
        // reopening the app from the recent list repeats the old intent
        if ((i.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0) return false;
        pending = new Intent(i);
        return true;
    }

    private static synchronized Intent claim() {
        Intent i = pending;
        pending = null;
        return i;
    }

    @PluginMethod
    public void take(PluginCall call) {
        final Intent intent = claim();
        if (intent == null) { call.resolve(new JSObject()); return; }
        new Thread(() -> {
            JSObject result = new JSObject();
            CharSequence text = intent.getCharSequenceExtra(Intent.EXTRA_TEXT);
            if (text != null) result.put("text", text.toString());
            String title = intent.getStringExtra(Intent.EXTRA_SUBJECT);
            if (title != null) result.put("title", title);
            Uri uri = firstStream(intent);
            if (uri != null) {
                try { copyIn(uri, intent.getType(), result); }
                catch (Exception e) { result.put("problem", e.getMessage() == null ? "Couldn't open that file" : e.getMessage()); }
            }
            call.resolve(result);
        }).start();
    }

    @SuppressWarnings("deprecation")
    private static Uri firstStream(Intent intent) {
        if (Intent.ACTION_SEND_MULTIPLE.equals(intent.getAction())) {
            ArrayList<Uri> many = intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM);
            return many == null || many.isEmpty() ? null : many.get(0);
        }
        return intent.getParcelableExtra(Intent.EXTRA_STREAM);
    }

    private void copyIn(Uri uri, String declared, JSObject result) throws Exception {
        // Only content another app is handing over: never a file path, and never our own private files.
        String authority = uri.getAuthority();
        if (!ContentResolver.SCHEME_CONTENT.equals(uri.getScheme()) || authority == null || authority.startsWith(getContext().getPackageName())) {
            throw new Exception("That file can't be shared to Primegram");
        }
        ContentResolver resolver = getContext().getContentResolver();
        String mime = resolver.getType(uri);
        if (mime == null) mime = declared;
        if (mime == null || !(mime.startsWith("image/") || mime.startsWith("video/"))) throw new Exception("Only photos and videos can be posted");

        String name = mime.startsWith("video/") ? "shared.mp4" : "shared.jpg";
        try (Cursor c = resolver.query(uri, new String[] { OpenableColumns.DISPLAY_NAME }, null, null, null)) {
            if (c != null && c.moveToFirst() && c.getString(0) != null) name = c.getString(0);
        }
        File out = new File(emptied("share_in"), safe(name));
        long total = 0;
        try (InputStream in = resolver.openInputStream(uri); OutputStream os = new FileOutputStream(out)) {
            if (in == null) throw new Exception("Couldn't open that file");
            byte[] buffer = new byte[64 * 1024];
            int read;
            while ((read = in.read(buffer)) > 0) {
                total += read;
                if (total > MAX_BYTES) { out.delete(); throw new Exception("That file is too big to share"); }
                os.write(buffer, 0, read);
            }
        }
        result.put("path", out.getAbsolutePath());
        result.put("name", name);
        result.put("mime", mime);
    }

    /** A cache folder holding only the newest item. */
    private File emptied(String folder) {
        File dir = new File(getContext().getCacheDir(), folder);
        if (!dir.exists()) dir.mkdirs();
        File[] old = dir.listFiles();
        if (old != null) for (File f : old) f.delete();
        return dir;
    }

    private static String safe(String name) {
        String s = name.replaceAll("[^A-Za-z0-9._-]", "_");
        if (s.length() > 80) s = s.substring(s.length() - 80);
        return s.startsWith(".") || s.isEmpty() ? "file" + s : s;
    }

    @PluginMethod
    public void stageStart(PluginCall call) {
        try {
            staged = new File(emptied("to_studio"), safe(call.getString("name", "video.mp4")));
            if (!staged.createNewFile()) throw new Exception("exists");
            call.resolve();
        } catch (Exception e) {
            call.reject("Couldn't prepare the video");
        }
    }

    @PluginMethod
    public void stageAppend(PluginCall call) {
        String data = call.getString("data");
        if (staged == null || data == null) { call.reject("Nothing to add to"); return; }
        try (OutputStream os = new FileOutputStream(staged, true)) {
            os.write(Base64.decode(data, Base64.DEFAULT));
            call.resolve();
        } catch (Exception e) {
            call.reject("Couldn't prepare the video");
        }
    }

    @PluginMethod
    public void openStudio(PluginCall call) {
        if (staged == null || !staged.isFile()) { call.reject("No video prepared"); return; }
        Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", staged);
        Intent send = new Intent(Intent.ACTION_SEND)
                .setType("video/*")
                .setPackage(STUDIO)
                .putExtra(Intent.EXTRA_STREAM, uri)
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
        send.setClipData(ClipData.newRawUri("video", uri));
        JSObject result = new JSObject();
        try {
            getContext().startActivity(send);
            result.put("opened", true);
        } catch (ActivityNotFoundException e) {
            result.put("opened", false);
        }
        call.resolve(result);
    }
}
