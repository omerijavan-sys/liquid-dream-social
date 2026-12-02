package com.primegram.app;

import android.animation.ObjectAnimator;
import android.animation.ValueAnimator;
import android.Manifest;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.graphics.drawable.ColorDrawable;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.Gravity;
import android.view.View;
import android.view.WindowManager;
import android.view.animation.LinearInterpolator;
import android.webkit.WebView;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;
import com.getcapacitor.BridgeActivity;

/**
 * The "digital assistant" window: a transparent screen that shows only Aurora over whatever you were doing
 * (home screen, another app or the lock screen). It loads Primegram's /assistant page, never the full app.
 *
 * Loading that page takes a moment when the app was closed, so a native orb appears at the bottom straight away
 * (like Siri) and hands over to the page once it is ready.
 */
public class AssistantActivity extends BridgeActivity {
    private static final String URL = "https://primegramx.co.ke/assistant";
    /** True while the overlay is on screen, so the always-listening service lets go of the microphone. */
    static volatile boolean visible = false;
    static volatile AssistantActivity current;

    private static final int REQ_MIC = 4177;
    private FrameLayout placeholder;
    private TextView label;
    private final Handler ui = new Handler(Looper.getMainLooper());
    private final Runnable slow = () -> { if (label != null) label.setText("Still connecting… check your internet"); };
    private final Runnable failed = () -> { if (label != null) label.setText("Couldn't reach Aurora. Tap to close."); };

    /** Capacitor calls setTheme(AppTheme.NoActionBar) in onCreate, an opaque grey theme; keep the see-through one. */
    @Override
    public void setTheme(int resid) { super.setTheme(R.style.AppTheme_Assistant); }

    private int dp(float v) { return Math.round(v * getResources().getDisplayMetrics().density); }

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(AppIconPlugin.class);
        registerPlugin(GalleryPlugin.class);
        registerPlugin(MusicServicePlugin.class);
        registerPlugin(AppUpdatePlugin.class);
        registerPlugin(NotifyConfigPlugin.class);
        registerPlugin(AuroraDevicePlugin.class);
        AuroraWakeService.pauseNow();
        super.onCreate(savedInstanceState);
        current = this;
        // "Hey Aurora" stops if Android killed it (or after an update); restarting is only allowed while we're on screen
        try { if (AuroraWakeService.enabled(this) && !AuroraWakeService.running) AuroraWakeService.setEnabled(this, true); } catch (RuntimeException ignored) { }
        // Like Siri, Aurora can be asked from the lock screen. Anything that opens an app asks you to unlock first.
        if (Build.VERSION.SDK_INT >= 27) { setShowWhenLocked(true); setTurnScreenOn(true); }
        else getWindow().addFlags(WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED | WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON);
        getWindow().setFormat(android.graphics.PixelFormat.TRANSLUCENT); // a window with an alpha channel, so transparent pixels show the home screen
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_HARDWARE_ACCELERATED);
        getWindow().setBackgroundDrawable(new ColorDrawable(Color.TRANSPARENT));
        getWindow().getDecorView().setBackgroundColor(Color.TRANSPARENT);
        getWindow().clearFlags(WindowManager.LayoutParams.FLAG_DIM_BEHIND);
        getWindow().setStatusBarColor(Color.TRANSPARENT);
        getWindow().setNavigationBarColor(Color.TRANSPARENT);
        if (getBridge() != null && getBridge().getWebView() != null) {
            WebView w = getBridge().getWebView();
            w.setBackgroundColor(Color.TRANSPARENT);
            w.setLayerType(View.LAYER_TYPE_HARDWARE, null);
            // nothing between the page and your home screen may paint a background
            for (android.view.ViewParent v = w.getParent(); v instanceof View; v = v.getParent()) ((View) v).setBackgroundColor(Color.TRANSPARENT);
            if (Build.VERSION.SDK_INT >= 29 && Build.VERSION.SDK_INT < 33) w.getSettings().setForceDark(android.webkit.WebSettings.FORCE_DARK_OFF);
            // Ask for the microphone first if needed; the page loads (and starts listening) as soon as that is answered.
            if (ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) w.loadUrl(URL);
            else ActivityCompat.requestPermissions(this, new String[]{Manifest.permission.RECORD_AUDIO}, REQ_MIC);
        }
        showPlaceholder();
        AuroraChime.play(this);
    }

    /** Aurora's orb and glow at the bottom of the screen, drawn natively so it shows on the very first frame. */
    private void showPlaceholder() {
        placeholder = new FrameLayout(this);
        placeholder.setClickable(true);
        placeholder.setOnClickListener(v -> finish()); // tap outside to dismiss, like Siri

        // soft purple glow rising from the bottom edge
        View glow = new View(this);
        GradientDrawable g = new GradientDrawable(GradientDrawable.Orientation.BOTTOM_TOP,
                new int[]{0x997C3AED, 0x553B82F6, 0x00000000});
        glow.setBackground(g);
        placeholder.addView(glow, new FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, dp(260), Gravity.BOTTOM));

        // glass pill with the orb and a status line
        LinearLayout pill = new LinearLayout(this);
        pill.setOrientation(LinearLayout.HORIZONTAL);
        pill.setGravity(Gravity.CENTER_VERTICAL);
        pill.setPadding(dp(12), dp(12), dp(20), dp(12));
        GradientDrawable glass = new GradientDrawable();
        glass.setCornerRadius(dp(32));
        glass.setColor(0xB3141228);
        glass.setStroke(dp(1), 0x33FFFFFF);
        pill.setBackground(glass);
        pill.setClickable(true); // taps on the pill don't dismiss

        FrameLayout orb = new FrameLayout(this);
        ImageView core = new ImageView(this);
        core.setImageResource(R.drawable.aurora_orb_core);
        ImageView rim = new ImageView(this);
        rim.setImageResource(R.drawable.aurora_orb_rim);
        orb.addView(core, new FrameLayout.LayoutParams(dp(68), dp(68)));
        orb.addView(rim, new FrameLayout.LayoutParams(dp(68), dp(68)));
        ObjectAnimator spin = ObjectAnimator.ofFloat(core, View.ROTATION, 0f, 360f);
        spin.setDuration(6000); spin.setRepeatCount(ValueAnimator.INFINITE); spin.setInterpolator(new LinearInterpolator()); spin.start();
        ObjectAnimator pulse = ObjectAnimator.ofFloat(orb, View.SCALE_X, 1f, 1.08f);
        pulse.setDuration(900); pulse.setRepeatCount(ValueAnimator.INFINITE); pulse.setRepeatMode(ValueAnimator.REVERSE); pulse.start();
        ObjectAnimator pulseY = ObjectAnimator.ofFloat(orb, View.SCALE_Y, 1f, 1.08f);
        pulseY.setDuration(900); pulseY.setRepeatCount(ValueAnimator.INFINITE); pulseY.setRepeatMode(ValueAnimator.REVERSE); pulseY.start();
        pill.addView(orb, new LinearLayout.LayoutParams(dp(68), dp(68)));

        LinearLayout texts = new LinearLayout(this);
        texts.setOrientation(LinearLayout.VERTICAL);
        TextView title = new TextView(this);
        title.setText("AURORA");
        title.setTextColor(0x80FFFFFF); title.setTextSize(11); title.setLetterSpacing(0.25f);
        label = new TextView(this);
        label.setText("Getting ready…");
        label.setTextColor(Color.WHITE); label.setTextSize(15);
        texts.addView(title); texts.addView(label);
        LinearLayout.LayoutParams tl = new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f);
        tl.leftMargin = dp(12);
        pill.addView(texts, tl);

        int navInset = 0;
        int id = getResources().getIdentifier("navigation_bar_height", "dimen", "android");
        if (id > 0) navInset = getResources().getDimensionPixelSize(id);
        FrameLayout.LayoutParams pl = new FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.WRAP_CONTENT, Gravity.BOTTOM);
        pl.setMargins(dp(12), 0, dp(12), dp(16) + navInset);
        placeholder.addView(pill, pl);

        addContentView(placeholder, new FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        pill.setTranslationY(dp(120));
        pill.animate().translationY(0).setDuration(280).start();
        ui.postDelayed(slow, 6000);
        ui.postDelayed(failed, 15000);
    }

    /** Called by the page once Aurora is on screen: fade the native placeholder out. */
    void webReady() {
        ui.removeCallbacks(slow); ui.removeCallbacks(failed);
        final View p = placeholder;
        if (p == null) return;
        placeholder = null;
        p.animate().alpha(0f).setDuration(180).withEndAction(() -> {
            if (p.getParent() instanceof android.view.ViewGroup) ((android.view.ViewGroup) p.getParent()).removeView(p);
        }).start();
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode != REQ_MIC) return;
        // granted: the page starts listening on its own as it loads; denied: it still opens so the person can type
        if (getBridge() != null && getBridge().getWebView() != null) getBridge().getWebView().loadUrl(URL);
    }

    @Override public void onResume() { visible = true; AuroraWakeService.pauseNow(); super.onResume(); }
    @Override public void onPause() { visible = false; super.onPause(); }
    @Override public void onDestroy() { ui.removeCallbacksAndMessages(null); if (current == this) current = null; super.onDestroy(); }

    /** Invoked again while already open (gesture, tile or wake word): tell the page to start a fresh request. */
    @Override
    protected void onNewIntent(android.content.Intent intent) {
        super.onNewIntent(intent);
        AuroraChime.play(this);
        if (getBridge() != null) getBridge().triggerWindowJSEvent("auroraAssist");
    }
}
