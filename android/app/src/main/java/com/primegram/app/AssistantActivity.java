package com.primegram.app;

import android.graphics.Color;
import android.os.Bundle;
import android.webkit.WebView;
import com.getcapacitor.BridgeActivity;

/**
 * The "digital assistant" window: a transparent screen that shows only Aurora's orb and glow over whatever you were doing
 * (for example the home screen). It loads Primegram's /assistant page, never the full app.
 */
public class AssistantActivity extends BridgeActivity {
    private static final String URL = "https://primegramx.co.ke/assistant";

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(AppIconPlugin.class);
        registerPlugin(GalleryPlugin.class);
        registerPlugin(MusicServicePlugin.class);
        registerPlugin(AppUpdatePlugin.class);
        registerPlugin(NotifyConfigPlugin.class);
        registerPlugin(AuroraDevicePlugin.class);
        super.onCreate(savedInstanceState);
        if (getBridge() != null && getBridge().getWebView() != null) {
            WebView w = getBridge().getWebView();
            w.setBackgroundColor(Color.TRANSPARENT);
            w.loadUrl(URL);
        }
        getWindow().setBackgroundDrawableResource(android.R.color.transparent);
    }
}
