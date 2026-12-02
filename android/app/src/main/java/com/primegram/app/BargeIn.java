package com.primegram.app;

import android.media.AudioFormat;
import android.media.AudioRecord;
import android.media.MediaRecorder;
import android.media.audiofx.AcousticEchoCanceler;
import android.media.audiofx.AutomaticGainControl;
import android.media.audiofx.NoiseSuppressor;

/**
 * "Talk to interrupt": a very light voice-activity detector that runs only while Aurora is speaking.
 * It records from the VOICE_COMMUNICATION source with Android's acoustic echo canceller attached, so Aurora's own
 * voice from the speaker is removed and only a person talking over her trips it.
 */
final class BargeIn {
    interface Listener { void onVoice(); }

    private static final int RATE = 16000;
    private volatile boolean active;
    private Thread worker;

    synchronized void start(Listener l) {
        if (active) return;
        active = true;
        worker = new Thread(() -> loop(l), "aurora-barge");
        worker.start();
    }

    synchronized void stop() {
        active = false;
        Thread t = worker; worker = null;
        if (t != null && t != Thread.currentThread()) { try { t.join(500); } catch (InterruptedException ignored) { } }
    }

    private void loop(Listener l) {
        AudioRecord rec = null; AcousticEchoCanceler aec = null; NoiseSuppressor ns = null; AutomaticGainControl agc = null;
        try {
            int min = AudioRecord.getMinBufferSize(RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT);
            rec = new AudioRecord(MediaRecorder.AudioSource.VOICE_COMMUNICATION, RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT, Math.max(min, 4096) * 2);
            if (rec.getState() != AudioRecord.STATE_INITIALIZED) return;
            int sid = rec.getAudioSessionId();
            if (AcousticEchoCanceler.isAvailable()) { aec = AcousticEchoCanceler.create(sid); if (aec != null) aec.setEnabled(true); }
            if (NoiseSuppressor.isAvailable()) { ns = NoiseSuppressor.create(sid); if (ns != null) ns.setEnabled(true); }
            if (AutomaticGainControl.isAvailable()) { agc = AutomaticGainControl.create(sid); if (agc != null) agc.setEnabled(true); }
            rec.startRecording();
            short[] buf = new short[512]; // ~32 ms
            double noise = 400; int loud = 0; long begin = System.currentTimeMillis();
            while (active) {
                int n = rec.read(buf, 0, buf.length);
                if (n <= 0) { if (n < 0) break; continue; }
                double s = 0; for (int i = 0; i < n; i++) s += (double) buf[i] * buf[i];
                double rms = Math.sqrt(s / n);
                if (System.currentTimeMillis() - begin < 500) { noise = Math.max(noise, rms); continue; } // let the echo canceller settle
                boolean voice = rms > Math.max(1500, noise * 3.2);
                if (voice) loud++; else { loud = Math.max(0, loud - 1); noise = noise * 0.97 + rms * 0.03; }
                if (loud >= 6) { active = false; l.onVoice(); return; } // ~200 ms of real speech
            }
        } catch (Throwable ignored) {
        } finally {
            active = false;
            try { if (aec != null) aec.release(); } catch (Throwable ignored) { }
            try { if (ns != null) ns.release(); } catch (Throwable ignored) { }
            try { if (agc != null) agc.release(); } catch (Throwable ignored) { }
            if (rec != null) { try { rec.stop(); } catch (Throwable ignored) { } try { rec.release(); } catch (Throwable ignored) { } }
        }
    }
}
