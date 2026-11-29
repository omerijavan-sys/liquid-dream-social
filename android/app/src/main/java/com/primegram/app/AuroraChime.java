package com.primegram.app;

import android.content.Context;
import android.media.AudioAttributes;
import android.media.MediaPlayer;
import android.os.SystemClock;

/** Aurora's "I'm listening" chime, like Siri's: played when "Hey Aurora" is heard and when her window opens. */
final class AuroraChime {
    private static volatile long last = 0;
    private AuroraChime() { }

    static void play(Context c) {
        long now = SystemClock.elapsedRealtime();
        if (now - last < 1500) return; // "Hey Aurora" already chimed; don't chime again when the window opens
        last = now;
        try {
            AudioAttributes a = new AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_ASSISTANCE_SONIFICATION)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                .build();
            MediaPlayer p = MediaPlayer.create(c.getApplicationContext(), R.raw.aurora_chime, a, 0);
            if (p == null) return;
            p.setOnCompletionListener(MediaPlayer::release);
            p.start();
        } catch (RuntimeException ignored) { }
    }
}
