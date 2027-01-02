package com.primegram.app;

import android.Manifest;
import android.content.Intent;
import android.content.pm.PackageManager;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import android.os.Bundle;
import android.view.KeyEvent;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    /** True while the app is on screen: pushes then stay inside the app instead of showing a system notification. */
    public static volatile int startedActivities = 0;
    public static boolean isForeground() { return startedActivities > 0; }

    public static final String ACTION_AURORA_ASSIST = "com.primegram.app.AURORA_ASSIST";
    /** Set when Android launched us as the digital assistant; the web app collects it with consumeAssist(). */
    public static volatile boolean assistPending = false;
    /** A page the assistant overlay asked the full app to open (for example /profile). */
    public static volatile String pendingPath = null;

    private void handleAssist(Intent i) {
        if (i == null) return;
        String path = i.getStringExtra("aurora_path");
        if (path != null && path.startsWith("/")) { pendingPath = path; if (getBridge() != null) getBridge().triggerWindowJSEvent("auroraAssist"); }
        String a = i.getAction();
        if (Intent.ACTION_ASSIST.equals(a) || "android.intent.action.VOICE_ASSIST".equals(a) || ACTION_AURORA_ASSIST.equals(a) || Intent.ACTION_VOICE_COMMAND.equals(a)) {
            assistPending = true;
            if (getBridge() != null) getBridge().triggerWindowJSEvent("auroraAssist");
        }
    }

    private void handleShare(Intent i) {
        if (ShareInboxPlugin.offer(i) && getBridge() != null) getBridge().triggerWindowJSEvent("primegramShare");
    }

    @Override
    protected void onNewIntent(Intent intent) { super.onNewIntent(intent); handleAssist(intent); handleShare(intent); }

    @Override
    public void onStart() { super.onStart(); startedActivities++; AuroraWakeService.pauseNow(); }

    @Override
    public void onStop() { super.onStop(); startedActivities = Math.max(0, startedActivities - 1); }

    /** Volume up also unmutes videos: tell the web app, then let Android change the volume as usual. */
    @Override
    public boolean onKeyDown(int keyCode, KeyEvent event) {
        if (keyCode == KeyEvent.KEYCODE_VOLUME_UP && getBridge() != null && getBridge().getWebView() != null) {
            getBridge().getWebView().post(() -> getBridge().getWebView().evaluateJavascript(
                "window.dispatchEvent(new Event('primegram:volume-up'))", null));
        }
        return super.onKeyDown(keyCode, event);
    }

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(AppIconPlugin.class);
        registerPlugin(GalleryPlugin.class);
        registerPlugin(MusicServicePlugin.class);
        registerPlugin(AppUpdatePlugin.class);
        registerPlugin(NotifyConfigPlugin.class);
        registerPlugin(AuroraDevicePlugin.class);
        registerPlugin(ShareInboxPlugin.class);
        // Google Play subscriptions exist only in the Play copy.
        try {
            @SuppressWarnings("unchecked")
            Class<? extends com.getcapacitor.Plugin> billing = (Class<? extends com.getcapacitor.Plugin>) Class.forName("com.primegram.app.PlayBillingPlugin");
            registerPlugin(billing);
        } catch (ClassNotFoundException ignored) { }
        super.onCreate(savedInstanceState);
        handleAssist(getIntent());
        // not when Android rebuilds the screen: that would add the same shared item twice
        if (savedInstanceState == null) handleShare(getIntent());
        // keep "Hey Aurora" running if the user switched always-listening on (allowed while the app is open)
        try { if (AuroraWakeService.enabled(this) && !AuroraWakeService.running) AuroraWakeService.setEnabled(this, true); } catch (RuntimeException ignored) { }
    }

    /** Ask for the microphone as soon as Primegram opens, so Aurora never meets a missing permission later. */
    @Override
    public void onResume() {
        super.onResume();
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED && !micAsked) {
            micAsked = true;
            ActivityCompat.requestPermissions(this, new String[]{Manifest.permission.RECORD_AUDIO}, 4107);
        }
    }
    private boolean micAsked = false;
}
