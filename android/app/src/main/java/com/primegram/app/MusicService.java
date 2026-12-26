package com.primegram.app;

import android.app.PendingIntent;
import android.content.Intent;
import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.media3.common.AudioAttributes;
import androidx.media3.common.C;
import androidx.media3.common.PlaybackException;
import androidx.media3.common.Player;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.session.MediaSession;
import androidx.media3.session.MediaSessionService;

/**
 * Plays the songs Primegram may stream itself (Audius, songs Primegram and PIXEL artists upload, and songs saved
 * in the app) in a media service, so they keep playing with the app closed or the screen off. Media3 shows the
 * song in a notification and on the lock screen with play, pause, next and previous, and headphone, Bluetooth and
 * car buttons work too. YouTube songs never come here: YouTube's terms forbid playing them with the app closed.
 * The app talks to it through MusicServicePlugin (see src/services/MusicEngine.ts).
 */
public class MusicService extends MediaSessionService {
    @Nullable private MediaSession session;

    @Override
    public void onCreate() {
        super.onCreate();
        ExoPlayer player = new ExoPlayer.Builder(this)
                .setAudioAttributes(new AudioAttributes.Builder()
                        .setUsage(C.USAGE_MEDIA)
                        .setContentType(C.AUDIO_CONTENT_TYPE_MUSIC)
                        .build(), /* handleAudioFocus= */ true) // calls and other apps' sound pause it
                .setHandleAudioBecomingNoisy(true) // pause when headphones come out
                .setWakeMode(C.WAKE_MODE_NETWORK)  // keep streaming with the screen off
                .build();
        // A song that can't load moves on to the next one, also with the app closed.
        player.addListener(new Player.Listener() {
            @Override public void onPlayerError(@NonNull PlaybackException error) {
                if (player.hasNextMediaItem()) {
                    player.seekToNextMediaItem();
                    player.prepare();
                    player.play();
                }
            }
        });
        Intent open = getPackageManager().getLaunchIntentForPackage(getPackageName());
        if (open == null) open = new Intent(this, MainActivity.class);
        open.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent tap = PendingIntent.getActivity(this, 0, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        session = new MediaSession.Builder(this, player).setSessionActivity(tap).build();
    }

    @Nullable
    @Override
    public MediaSession onGetSession(@NonNull MediaSession.ControllerInfo controllerInfo) {
        return session;
    }

    /** Swiping Primegram away keeps a playing song going; a paused or finished one closes the service. */
    @Override
    public void onTaskRemoved(@Nullable Intent rootIntent) {
        Player player = session != null ? session.getPlayer() : null;
        if (player == null || !player.getPlayWhenReady() || player.getMediaItemCount() == 0
                || player.getPlaybackState() == Player.STATE_ENDED) {
            stopSelf();
        }
    }

    @Override
    public void onDestroy() {
        if (session != null) {
            session.getPlayer().release();
            session.release();
            session = null;
        }
        super.onDestroy();
    }
}
