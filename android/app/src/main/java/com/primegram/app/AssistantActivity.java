package com.primegram.app;

import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.view.WindowManager;
import android.webkit.WebView;
import com.getcapacitor.BridgeActivity;

/**
 * The "digital assistant" window: a transparent screen that shows only Aurora's orb and glow over whatever you were doing
 * (home screen, another app or the lock screen). It loads Primegram's /assistant page, never the full app.
 */
public class AssistantActivity extends BridgeActivity {
    private static final String URL = "https://primegramx.co.ke/assistant";
    /** True while the overlay is on screen, so the always-listening service lets go of the microphone. */
    static volatile boolean visible = false;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(AppIconPlugin.class);
        registerPlugin(GalleryPlugin.class);
        registerPlugin(MusicServicePlugin.class);
        registerPlugin(AppUpdatePlugin.class);
        registerPlugin(NotifyConfigPlugin.class);
        registerPlugin(AuroraDevicePlugin.class);
        super.onCreate(savedInstanceState);
        // Like Siri, Aurora can be asked from the lock screen. Anything that opens an app asks you to unlock first.
        if (Build.VERSION.SDK_INT >= 27) { setShowWhenLocked(true); setTurnScreenOn(true); }
        else getWindow().addFlags(WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED | WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON);
        if (getBridge() != null && getBridge().getWebView() != null) {
            WebView w = getBridge().getWebView();
            w.setBackgroundColor(Color.TRANSPARENT);
            w.loadUrl(URL);
        }
        getWindow().setBackgroundDrawableResource(android.R.color.transparent);
    }

    @Override public void onResume() { super.onResume(); visible = true; }
    @Override public void onPause() { visible = false; super.onPause(); }

    /** Invoked again while already open (gesture, tile or wake word): tell the page to start a fresh request. */
    @Override
    protected void onNewIntent(android.content.Intent intent) {
        super.onNewIntent(intent);
        if (getBridge() != null) getBridge().triggerWindowJSEvent("auroraAssist");
    }
}
