package com.primegram.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.Bundle;
import android.media.AudioManager;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;

/**
 * Optional "always listening" mode: keeps listening for "Hey Aurora" while the phone is unlocked and in use, even when
 * Primegram is closed, then opens Aurora's overlay. It shows a permanent notification (Android requires it) and uses
 * more battery, so it is off until the user switches it on. Pauses while the screen is off and while Aurora is open.
 */
public class AuroraWakeService extends Service {
    static final String CHANNEL = "aurora_wake";
    static final int ID = 4231;
    static final String PREFS = "aurora";
    static final String KEY = "always_listen";
    static volatile String pendingWake = null;
    static volatile boolean running = false;
    static volatile AuroraWakeService instance;

    /* The speech service beeps every time the listener opens or closes the mic (every few seconds while idle).
       Those beeps play on the notification / system / music streams, so we mute them for a split second around
       each open and close, never while music is playing, and only streams we muted ourselves are restored. */
    private final Set<Integer> mutedByUs = new HashSet<>();
    private final Runnable unmuteTask = this::unmuteBeeps;
    private void muteBeeps() {
        try {
            AudioManager am = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
            if (am == null) return;
            int[] streams = { AudioManager.STREAM_NOTIFICATION, AudioManager.STREAM_SYSTEM, AudioManager.STREAM_MUSIC };
            for (int st : streams) {
                if (mutedByUs.contains(st)) continue;
                if (st == AudioManager.STREAM_MUSIC && am.isMusicActive()) continue; // never silence the user's music
                try { if (!am.isStreamMute(st)) { am.adjustStreamVolume(st, AudioManager.ADJUST_MUTE, 0); mutedByUs.add(st); } }
                catch (RuntimeException ignored) { } // e.g. Do Not Disturb forbids it
            }
            h.removeCallbacks(unmuteTask);
            h.postDelayed(unmuteTask, 1100);
        } catch (RuntimeException ignored) { }
    }
    private void unmuteBeeps() {
        h.removeCallbacks(unmuteTask);
        if (mutedByUs.isEmpty()) return;
        try {
            AudioManager am = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
            if (am != null) for (int st : mutedByUs) { try { am.adjustStreamVolume(st, AudioManager.ADJUST_UNMUTE, 0); } catch (RuntimeException ignored) { } }
        } catch (RuntimeException ignored) { }
        mutedByUs.clear();
    }

    /** Aurora's window or the app is about to use the microphone: let go of it now, not on the next 2-second check. */
    static void pauseNow() {
        final AuroraWakeService s = instance;
        if (s != null) s.h.post(s::release);
    }
    private void release() {
        if (vosk != null) vosk.stop();
        muteBeeps();
        if (sr != null) { try { sr.cancel(); sr.destroy(); } catch (RuntimeException ignored) { } sr = null; }
        listening = false;
    }

    private final Handler h = new Handler(Looper.getMainLooper());
    private SpeechRecognizer sr;
    private VoskWake vosk;
    private int errors = 0;
    private boolean listening = false;

    static boolean enabled(Context c) { return c.getSharedPreferences(PREFS, MODE_PRIVATE).getBoolean(KEY, false); }
    static void setEnabled(Context c, boolean on) {
        SharedPreferences.Editor e = c.getSharedPreferences(PREFS, MODE_PRIVATE).edit(); e.putBoolean(KEY, on); e.apply();
        Intent i = new Intent(c, AuroraWakeService.class);
        if (on) { if (Build.VERSION.SDK_INT >= 26) c.startForegroundService(i); else c.startService(i); }
        else c.stopService(i);
    }

    @Override public IBinder onBind(Intent intent) { return null; }

    @Override public void onCreate() {
        super.onCreate();
        instance = this;
        NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (Build.VERSION.SDK_INT >= 26 && nm.getNotificationChannel(CHANNEL) == null) {
            NotificationChannel ch = new NotificationChannel(CHANNEL, "Hey Aurora", NotificationManager.IMPORTANCE_MIN);
            ch.setShowBadge(false);
            nm.createNotificationChannel(ch);
        }
    }

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null && "STOP".equals(intent.getAction())) { setEnabled(this, false); stopSelf(); return START_NOT_STICKY; }
        Intent open = new Intent(this, AssistantActivity.class).setAction(MainActivity.ACTION_AURORA_ASSIST).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        int pf = Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0;
        PendingIntent tap = PendingIntent.getActivity(this, 1, open, pf | PendingIntent.FLAG_UPDATE_CURRENT);
        PendingIntent stop = PendingIntent.getService(this, 2, new Intent(this, AuroraWakeService.class).setAction("STOP"), pf | PendingIntent.FLAG_UPDATE_CURRENT);
        Notification.Builder b = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(this, CHANNEL) : new Notification.Builder(this);
        Notification n = b.setSmallIcon(R.drawable.ic_stat_primegram)
            .setContentTitle("Aurora is listening for \"Hey Aurora\"")
            .setContentText("Tap to talk to her now")
            .setContentIntent(tap)
            .setOngoing(true)
            .addAction(new Notification.Action.Builder(null, "Turn off", stop).build())
            .build();
        try {
            if (Build.VERSION.SDK_INT >= 30) startForeground(ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE);
            else startForeground(ID, n);
        } catch (RuntimeException e) { BootReceiver.offer(this); stopSelf(); return START_NOT_STICKY; } // Android refused (e.g. started from the background): leave a one-tap notification
        running = true;
        unmuteBeeps(); // never leave a stream muted if the service restarts mid-beep
        h.removeCallbacksAndMessages(null);
        h.post(this::loop);
        return START_STICKY;
    }

    /** Listens only while the screen is on and Aurora isn't already open; checks again every couple of seconds. */
    private void loop() {
        if (!running) return;
        PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
        // the keyword spotter works with the screen off too; only the system-recogniser fallback needs the screen on
        boolean free = !AssistantActivity.visible && !MainActivity.isForeground();
        boolean screenOn = pm.isInteractive();
        if (free) holdCpu(true);
        if (!free) { holdCpu(false); if (sr != null || (vosk != null && vosk.running())) release(); h.postDelayed(this::loop, 2000); return; }
        if (vosk == null) vosk = new VoskWake(this, new VoskWake.Listener() {
            @Override public void onWake() { h.post(() -> wake("")); }
            @Override public void onStatus(String t) { h.post(() -> note(t)); }
        });
        // The keyword spotter reads the mic without audio focus, so music keeps playing. The system recogniser (which
        // pauses music) is only a fallback while the spotter's model is unavailable and nothing is playing.
        vosk.start();
        if (vosk.ready()) { if (sr != null) stopRec(); }
        else if (screenOn && !vosk.busy() && vosk.unavailable() && !musicOn() && !listening) startRec();
        h.postDelayed(this::loop, 2000);
    }

    private boolean musicOn() {
        try { AudioManager am = (AudioManager) getSystemService(Context.AUDIO_SERVICE); return am != null && am.isMusicActive(); }
        catch (RuntimeException e) { return false; }
    }

    private String lastNote = "";
    /** Shows setup progress (the speech model downloads once) in the permanent notification. */
    private void note(String t) {
        if (t == null || t.equals(lastNote) || !running) return;
        lastNote = t;
        try {
            Notification.Builder b = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(this, CHANNEL) : new Notification.Builder(this);
            Notification n = b.setSmallIcon(R.drawable.ic_stat_primegram).setContentTitle("Aurora is listening for \"Hey Aurora\"").setContentText(t).setOngoing(true).build();
            ((NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE)).notify(ID, n);
        } catch (RuntimeException ignored) { }
    }

    private void startRec() {
        if (!SpeechRecognizer.isRecognitionAvailable(this)) return;
        if (sr == null) {
            sr = SpeechRecognizer.createSpeechRecognizer(this);
            sr.setRecognitionListener(new RecognitionListener() {
                @Override public void onReadyForSpeech(Bundle p) { errors = 0; }
                @Override public void onBeginningOfSpeech() { }
                @Override public void onRmsChanged(float v) { }
                @Override public void onBufferReceived(byte[] b) { }
                @Override public void onEndOfSpeech() { muteBeeps(); }
                @Override public void onEvent(int t, Bundle p) { }
                @Override public void onPartialResults(Bundle r) { check(r); }
                @Override public void onResults(Bundle r) { muteBeeps(); listening = false; if (!check(r)) restart(150); }
                @Override public void onError(int e) {
                    muteBeeps();
                    listening = false;
                    boolean quiet = e == SpeechRecognizer.ERROR_NO_MATCH || e == SpeechRecognizer.ERROR_SPEECH_TIMEOUT;
                    if (!quiet) errors++;
                    restart(quiet ? 150 : Math.min(10000, 1000L * errors));
                }
            });
        }
        Intent i = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
        i.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
        i.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true);
        i.putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, true);
        i.putExtra(RecognizerIntent.EXTRA_LANGUAGE, "en-US");
        muteBeeps();
        try { sr.startListening(i); listening = true; } catch (RuntimeException e) { listening = false; }
    }

    private void restart(long ms) { h.postDelayed(() -> { if (running && !listening) loop(); }, ms); }

    private void stopRec() {
        if (sr != null) { try { sr.cancel(); } catch (RuntimeException ignored) { } }
        listening = false;
    }

    private static final Set<String> SOUNDS = new HashSet<>(Arrays.asList("aurora", "auroras", "arora", "orora", "aurore", "aurara", "urora", "laura", "lora", "dora", "aura", "eurora", "ororo", "arura", "aurola"));
    private static int lev(String a, String b) {
        int[] d = new int[b.length() + 1];
        for (int j = 0; j <= b.length(); j++) d[j] = j;
        for (int i = 1; i <= a.length(); i++) {
            int prev = d[0]; d[0] = i;
            for (int j = 1; j <= b.length(); j++) { int t = d[j]; d[j] = Math.min(Math.min(d[j] + 1, d[j - 1] + 1), prev + (a.charAt(i - 1) == b.charAt(j - 1) ? 0 : 1)); prev = t; }
        }
        return d[b.length()];
    }

    /** Looks for "Aurora" near the start of what was heard; anything after it becomes the first request. */
    private boolean check(Bundle r) {
        ArrayList<String> m = r.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
        if (m == null || m.isEmpty()) return false;
        String[] w = m.get(0).toLowerCase(Locale.ROOT).replaceAll("[^a-z' ]+", " ").trim().split("\\s+");
        for (int i = 0; i < w.length && i <= 2; i++) {
            String x = w[i].replaceAll("'s$", "");
            if (SOUNDS.contains(x) || (x.length() >= 4 && lev(x, "aurora") <= 2)) {
                StringBuilder rest = new StringBuilder();
                for (int k = i + 1; k < w.length; k++) rest.append(k > i + 1 ? " " : "").append(w[k]);
                wake(rest.toString());
                return true;
            }
        }
        return false;
    }

    private long lastWakeAt = 0;
    private android.os.PowerManager.WakeLock cpu;
    /** Keeps the processor awake while she is listening, so "Hey Aurora" still works with the screen off. */
    private void holdCpu(boolean on) {
        try {
            if (on && cpu == null) { cpu = ((PowerManager) getSystemService(Context.POWER_SERVICE)).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "primegram:aurora-wake"); cpu.setReferenceCounted(false); cpu.acquire(); }
            else if (!on && cpu != null) { if (cpu.isHeld()) cpu.release(); cpu = null; }
        } catch (RuntimeException ignored) { }
    }

    private void wake(String rest) {
        long now = System.currentTimeMillis();
        if (now - lastWakeAt < 1500) return; // cooldown: one wake per 1.5 s, so echoes and repeats don't fire twice
        lastWakeAt = now;
        release();
        AuroraChime.play(this); // she heard you
        pendingWake = rest;
        // Preferred: ask Android to show our assistant session (allowed because Aurora is the chosen assistant).
        if (AuroraVoiceInteractionService.instance != null) {
            try { AuroraVoiceInteractionService.instance.showSession(new Bundle(), 0); return; } catch (RuntimeException ignored) { }
        }
        Intent open = new Intent(this, AssistantActivity.class).setAction(MainActivity.ACTION_AURORA_ASSIST).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        // Android only lets a background service open a screen if the app may "display over other apps"
        boolean mayOpen = Build.VERSION.SDK_INT < 23 || android.provider.Settings.canDrawOverlays(this);
        if (mayOpen) { try { startActivity(open); return; } catch (RuntimeException ignored) { } }
        // otherwise: a full-screen / heads-up notification Android does allow ("Aurora is here · tap")
        try {
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (Build.VERSION.SDK_INT >= 26 && nm.getNotificationChannel("aurora_here") == null) {
                NotificationChannel ch = new NotificationChannel("aurora_here", "Aurora is listening", NotificationManager.IMPORTANCE_HIGH);
                ch.setShowBadge(false); nm.createNotificationChannel(ch);
            }
            int pf = Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0;
            PendingIntent pi = PendingIntent.getActivity(this, 3, open, pf | PendingIntent.FLAG_UPDATE_CURRENT);
            Notification.Builder nb = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(this, "aurora_here") : new Notification.Builder(this);
            nb.setSmallIcon(R.drawable.ic_stat_primegram).setContentTitle("Aurora heard you").setContentText("Tap to talk. Turn on \"Display over other apps\" for Primegram to open her hands-free.")
              .setContentIntent(pi).setFullScreenIntent(pi, true).setAutoCancel(true).setCategory(Notification.CATEGORY_CALL);
            nm.notify(7731, nb.build());
        } catch (RuntimeException ignored) { }
    }

    @Override public void onDestroy() {
        holdCpu(false);
        unmuteBeeps();
        if (vosk != null) { vosk.destroy(); vosk = null; }
        if (instance == this) instance = null;
        running = false;
        h.removeCallbacksAndMessages(null);
        if (sr != null) { try { sr.destroy(); } catch (RuntimeException ignored) { } sr = null; }
        super.onDestroy();
    }
}
