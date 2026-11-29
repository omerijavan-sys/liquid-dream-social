package com.primegram.app;

import android.accessibilityservice.AccessibilityService;
import android.accessibilityservice.GestureDescription;
import android.graphics.Path;
import android.os.Bundle;
import android.view.accessibility.AccessibilityEvent;
import android.view.accessibility.AccessibilityNodeInfo;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/** Lets Aurora tap, scroll and type in any app. It runs only after the user switches it on in Android Settings. */
public class AuroraAccessibilityService extends AccessibilityService {
    static volatile AuroraAccessibilityService instance;

    @Override protected void onServiceConnected() { instance = this; }
    @Override public void onAccessibilityEvent(AccessibilityEvent e) { }
    @Override public void onInterrupt() { }
    @Override public boolean onUnbind(android.content.Intent i) { instance = null; return super.onUnbind(i); }
    @Override public void onDestroy() { instance = null; super.onDestroy(); }

    static boolean enabled() { return instance != null; }

    private static String low(CharSequence s) { return s == null ? "" : s.toString().toLowerCase(Locale.ROOT).trim(); }

    private void collect(AccessibilityNodeInfo n, List<AccessibilityNodeInfo> out, String want, int depth) {
        if (n == null || depth > 40) return;
        String t = low(n.getText()), d = low(n.getContentDescription());
        if (!want.isEmpty() && (t.equals(want) || d.equals(want) || t.contains(want) || d.contains(want))) out.add(n);
        for (int i = 0; i < n.getChildCount(); i++) collect(n.getChild(i), out, want, depth + 1);
    }

    /** Taps the on-screen item whose text or description matches. Exact matches win over partial ones. */
    boolean tap(String text) {
        AccessibilityNodeInfo root = getRootInActiveWindow();
        if (root == null) return false;
        String want = low(text);
        List<AccessibilityNodeInfo> hits = new ArrayList<>();
        collect(root, hits, want, 0);
        if (hits.isEmpty()) return false;
        AccessibilityNodeInfo best = hits.get(0);
        for (AccessibilityNodeInfo h : hits) if (low(h.getText()).equals(want) || low(h.getContentDescription()).equals(want)) { best = h; break; }
        AccessibilityNodeInfo n = best;
        while (n != null && !n.isClickable()) n = n.getParent();
        if (n != null) return n.performAction(AccessibilityNodeInfo.ACTION_CLICK);
        android.graphics.Rect r = new android.graphics.Rect();
        best.getBoundsInScreen(r);
        return gesture(r.centerX(), r.centerY(), r.centerX(), r.centerY(), 60);
    }

    boolean typeText(String text) {
        AccessibilityNodeInfo root = getRootInActiveWindow();
        if (root == null) return false;
        AccessibilityNodeInfo f = root.findFocus(AccessibilityNodeInfo.FOCUS_INPUT);
        if (f == null) {
            List<AccessibilityNodeInfo> all = new ArrayList<>();
            findEditable(root, all, 0);
            if (all.isEmpty()) return false;
            f = all.get(0);
            f.performAction(AccessibilityNodeInfo.ACTION_FOCUS);
        }
        Bundle b = new Bundle();
        b.putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, text);
        return f.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, b);
    }

    private void findEditable(AccessibilityNodeInfo n, List<AccessibilityNodeInfo> out, int depth) {
        if (n == null || depth > 40) return;
        if (n.isEditable()) out.add(n);
        for (int i = 0; i < n.getChildCount(); i++) findEditable(n.getChild(i), out, depth + 1);
    }

    boolean gesture(float x1, float y1, float x2, float y2, long ms) {
        Path p = new Path();
        p.moveTo(x1, y1);
        p.lineTo(x2, y2);
        GestureDescription g = new GestureDescription.Builder().addStroke(new GestureDescription.StrokeDescription(p, 0, ms)).build();
        return dispatchGesture(g, null, null);
    }

    boolean scroll(boolean down) {
        android.util.DisplayMetrics m = getResources().getDisplayMetrics();
        float x = m.widthPixels / 2f, a = m.heightPixels * 0.72f, b = m.heightPixels * 0.28f;
        return down ? gesture(x, a, x, b, 350) : gesture(x, b, x, a, 350);
    }

    boolean global(String k) {
        switch (k) {
            case "back": return performGlobalAction(GLOBAL_ACTION_BACK);
            case "home": return performGlobalAction(GLOBAL_ACTION_HOME);
            case "recents": return performGlobalAction(GLOBAL_ACTION_RECENTS);
            case "notifications": return performGlobalAction(GLOBAL_ACTION_NOTIFICATIONS);
            case "quicksettings": return performGlobalAction(GLOBAL_ACTION_QUICK_SETTINGS);
            case "lock": return android.os.Build.VERSION.SDK_INT >= 28 && performGlobalAction(GLOBAL_ACTION_LOCK_SCREEN);
            case "screenshot": return android.os.Build.VERSION.SDK_INT >= 28 && performGlobalAction(GLOBAL_ACTION_TAKE_SCREENSHOT);
            default: return false;
        }
    }

    /** Visible text on the current screen, for "what's on my screen". Capped, and never read from password fields. */
    String readScreen() {
        AccessibilityNodeInfo root = getRootInActiveWindow();
        if (root == null) return "";
        StringBuilder sb = new StringBuilder();
        read(root, sb, 0);
        return sb.length() > 1500 ? sb.substring(0, 1500) : sb.toString();
    }

    private void read(AccessibilityNodeInfo n, StringBuilder sb, int depth) {
        if (n == null || depth > 40 || sb.length() > 1500) return;
        if (!n.isPassword()) {
            CharSequence t = n.getText() != null ? n.getText() : n.getContentDescription();
            if (t != null && t.length() > 0) sb.append(t).append(". ");
        }
        for (int i = 0; i < n.getChildCount(); i++) read(n.getChild(i), sb, depth + 1);
    }
}
