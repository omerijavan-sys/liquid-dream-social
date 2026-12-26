package com.primegram.app;

import android.content.ComponentName;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import androidx.annotation.NonNull;
import androidx.core.content.ContextCompat;
import androidx.media3.common.MediaItem;
import androidx.media3.common.MediaMetadata;
import androidx.media3.common.PlaybackException;
import androidx.media3.common.Player;
import androidx.media3.session.MediaController;
import androidx.media3.session.SessionToken;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.common.util.concurrent.ListenableFuture;
import java.io.File;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.Executor;
import org.json.JSONObject;

/**
 * The app's side of MusicService (the Media3 player that keeps songs going with the app closed). It hands the
 * service a list of songs and reports what the service plays back to the web player ("native" events), so the
 * mini player, the hub and the lock screen always show the same song.
 */
@CapacitorPlugin(name = "MusicService")
public class MusicServicePlugin extends Plugin {
    private ListenableFuture<MediaController> future;
    private Executor main;
    private final Handler h = new Handler(Looper.getMainLooper());
    private MediaController live;
    private final Runnable tick = new Runnable() {
        @Override public void run() {
            MediaController c = live;
            if (c == null) return;
            emit(c, false, false);
            if (c.isPlaying()) h.postDelayed(this, 500);
        }
    };

    @Override
    public void load() {
        main = ContextCompat.getMainExecutor(getContext());
        SessionToken token = new SessionToken(getContext(), new ComponentName(getContext(), MusicService.class));
        future = new MediaController.Builder(getContext(), token).buildAsync();
        whenReady(null, c -> {
            live = c;
            c.addListener(new Player.Listener() {
                @Override public void onIsPlayingChanged(boolean isPlaying) {
                    emit(c, false, false);
                    h.removeCallbacks(tick);
                    if (isPlaying) h.postDelayed(tick, 500);
                }
                @Override public void onMediaItemTransition(MediaItem item, int reason) { emit(c, false, false); }
                @Override public void onPlaybackStateChanged(int state) { emit(c, state == Player.STATE_ENDED, false); }
                @Override public void onPlayerError(@NonNull PlaybackException error) { emit(c, false, true); }
            });
        });
    }

    private interface Use { void run(MediaController controller); }

    /** Runs once the service is connected, which takes a moment the first time. */
    private void whenReady(PluginCall call, Use use) {
        future.addListener(() -> {
            try {
                use.run(future.get());
                if (call != null) call.resolve();
            } catch (Exception e) {
                if (call != null) call.reject("The music player isn't ready: " + e.getMessage());
            }
        }, main);
    }

    private void emit(MediaController c, boolean ended, boolean error) { notifyListeners("native", state(c, ended, error)); }

    private JSObject state(MediaController c, boolean ended, boolean error) {
        JSObject o = new JSObject();
        o.put("index", c.getCurrentMediaItemIndex());
        o.put("pos", (int) Math.max(0, c.getCurrentPosition()));
        long d = c.getDuration();
        o.put("dur", d > 0 ? (int) d : 0);
        o.put("playing", c.isPlaying());
        o.put("ended", ended);
        o.put("error", error);
        // The song itself, so the app can show it again after it was closed and opened while music played.
        MediaItem item = c.getCurrentMediaItem();
        if (item != null) {
            o.put("title", item.mediaMetadata.title != null ? item.mediaMetadata.title.toString() : "");
            o.put("artist", item.mediaMetadata.artist != null ? item.mediaMetadata.artist.toString() : "");
            if (item.mediaMetadata.artworkUri != null) o.put("art", item.mediaMetadata.artworkUri.toString());
            if (item.localConfiguration != null) o.put("url", item.localConfiguration.uri.toString());
        }
        o.put("count", c.getMediaItemCount());
        return o;
    }

    /** Web addresses, or a song saved inside the app's own files. The service never opens other files on the phone. */
    private boolean allowed(String url) {
        if (url.startsWith("https://")) return true;
        if (!url.startsWith("file://")) return false;
        try {
            String path = new File(Uri.parse(url).getPath()).getCanonicalPath();
            String own = getContext().getFilesDir().getCanonicalPath();
            return path.startsWith(own + File.separator);
        } catch (Exception e) {
            return false;
        }
    }

    private List<MediaItem> items(PluginCall call) throws Exception {
        JSArray arr = call.getArray("items");
        List<MediaItem> out = new ArrayList<>();
        for (int i = 0; i < arr.length(); i++) {
            JSONObject o = arr.getJSONObject(i);
            String url = o.getString("url");
            if (!allowed(url)) throw new Exception("This song's address can't be played here");
            MediaMetadata.Builder meta = new MediaMetadata.Builder()
                    .setTitle(o.optString("title", "Primegram"))
                    .setArtist(o.optString("artist", ""));
            String art = o.optString("art", "");
            if (art.startsWith("https://")) meta.setArtworkUri(Uri.parse(art));
            out.add(new MediaItem.Builder().setMediaId(String.valueOf(System.nanoTime()) + "-" + i).setUri(url).setMediaMetadata(meta.build()).build());
        }
        return out;
    }

    /** Plays a list of songs inside the service so they keep going with the app closed. */
    @PluginMethod
    public void playQueue(PluginCall call) {
        final List<MediaItem> list;
        try { list = items(call); } catch (Exception e) { call.reject(e.getMessage()); return; }
        if (list.isEmpty()) { call.reject("No songs to play"); return; }
        int index = Math.max(0, Math.min(call.getInt("index", 0), list.size() - 1));
        long start = Math.max(0, call.getInt("start", 0));
        whenReady(call, c -> {
            c.setMediaItems(list, index, start);
            c.prepare();
            c.play();
        });
    }

    @PluginMethod
    public void appendQueue(PluginCall call) {
        final List<MediaItem> list;
        try { list = items(call); } catch (Exception e) { call.reject(e.getMessage()); return; }
        whenReady(call, c -> c.addMediaItems(list));
    }

    @PluginMethod
    public void control(PluginCall call) {
        String a = call.getString("action", "toggle");
        whenReady(call, c -> {
            if ("toggle".equals(a)) { if (c.isPlaying()) c.pause(); else { if (c.getPlaybackState() == Player.STATE_IDLE) c.prepare(); c.play(); } }
            else if ("next".equals(a)) c.seekToNextMediaItem();
            else if ("prev".equals(a)) c.seekToPrevious();
            else if ("stop".equals(a)) { c.stop(); c.clearMediaItems(); }
        });
    }

    @PluginMethod
    public void seek(PluginCall call) {
        long pos = Math.max(0, call.getInt("pos", 0));
        boolean play = Boolean.TRUE.equals(call.getBoolean("play", false));
        whenReady(call, c -> { c.seekTo(pos); if (play) c.play(); });
    }

    @PluginMethod
    public void stop(PluginCall call) {
        whenReady(call, c -> { c.stop(); c.clearMediaItems(); });
    }

    /** What the service is playing now (used when the app opens while music is already playing). */
    @PluginMethod
    public void getState(PluginCall call) {
        future.addListener(() -> {
            try {
                MediaController c = future.get();
                call.resolve(state(c, c.getPlaybackState() == Player.STATE_ENDED, false));
            } catch (Exception e) {
                call.reject("The music player isn't ready");
            }
        }, main);
    }

    @Override
    protected void handleOnDestroy() {
        h.removeCallbacks(tick);
        live = null;
        if (future != null) MediaController.releaseFuture(future);
    }
}
