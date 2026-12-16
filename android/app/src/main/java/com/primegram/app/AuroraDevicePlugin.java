package com.primegram.app;

import android.Manifest;
import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.database.Cursor;
import android.hardware.camera2.CameraCharacteristics;
import android.hardware.camera2.CameraManager;
import android.media.AudioManager;
import android.net.Uri;
import android.os.BatteryManager;
import android.provider.AlarmClock;
import android.provider.ContactsContract;
import android.provider.Settings;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.os.Bundle;
import java.util.ArrayList;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.util.List;
import java.util.Locale;

/** Lets Aurora operate the phone: open apps, call, text, alarms, timers, flashlight, volume, settings, directions. */
@CapacitorPlugin(
    name = "AuroraDevice",
    permissions = {
        @Permission(alias = "contacts", strings = { Manifest.permission.READ_CONTACTS }),
        @Permission(alias = "call", strings = { Manifest.permission.CALL_PHONE }),
        @Permission(alias = "mic", strings = { Manifest.permission.RECORD_AUDIO })
    }
)
public class AuroraDevicePlugin extends Plugin {

    private Context ctx() { return getContext(); }

    private boolean launch(Intent i) {
        unlockIfLocked();
        try {
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            ctx().startActivity(i);
            return true;
        } catch (ActivityNotFoundException | SecurityException e) {
            return false;
        }
    }

    /** On the lock screen, ask Android to unlock (PIN/fingerprint) so the app you asked for actually appears. */
    private void unlockIfLocked() {
        try {
            android.app.KeyguardManager km = (android.app.KeyguardManager) ctx().getSystemService(Context.KEYGUARD_SERVICE);
            if (km != null && km.isKeyguardLocked() && getActivity() != null && android.os.Build.VERSION.SDK_INT >= 26) km.requestDismissKeyguard(getActivity(), null);
        } catch (RuntimeException ignored) { }
    }

    private void done(PluginCall call, boolean ok, String msg) {
        JSObject r = new JSObject();
        r.put("ok", ok);
        if (msg != null) r.put("message", msg);
        call.resolve(r);
    }

    private static String norm(String s) { return s == null ? "" : s.toLowerCase(Locale.ROOT).replaceAll("[^a-z0-9]", ""); }

    /** Opens an installed app by (spoken) name, e.g. "whatsapp", "camera", "chrome". */
    @PluginMethod
    public void openApp(PluginCall call) {
        String want = norm(call.getString("name", ""));
        if (want.isEmpty()) { done(call, false, "Which app?"); return; }
        PackageManager pm = ctx().getPackageManager();
        Intent main = new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER);
        List<ResolveInfo> apps = pm.queryIntentActivities(main, 0);
        ResolveInfo best = null; int bestScore = 0; String bestLabel = "";
        for (ResolveInfo ri : apps) {
            String label = String.valueOf(ri.loadLabel(pm));
            String n = norm(label);
            int score = 0;
            if (n.equals(want)) score = 100;
            else if (n.startsWith(want)) score = 80;
            else if (n.contains(want)) score = 60;
            else if (want.contains(n) && n.length() >= 4) score = 40;
            if (score > bestScore) { bestScore = score; best = ri; bestLabel = label; }
        }
        if (best == null) { done(call, false, "I couldn't find an app called " + call.getString("name", "that") + "."); return; }
        Intent li = pm.getLaunchIntentForPackage(best.activityInfo.packageName);
        if (li == null || !launch(li)) { done(call, false, "I couldn't open " + bestLabel + "."); return; }
        JSObject r = new JSObject(); r.put("ok", true); r.put("label", bestLabel); call.resolve(r);
    }

    /** Looks a person up in the phone's contacts. */
    @PluginMethod
    public void findContact(PluginCall call) {
        if (getPermissionState("contacts") != PermissionState.GRANTED) { requestPermissionForAlias("contacts", call, "contactsPerm"); return; }
        doFind(call);
    }

    @PermissionCallback
    private void contactsPerm(PluginCall call) {
        if (getPermissionState("contacts") == PermissionState.GRANTED) doFind(call);
        else { JSObject r = new JSObject(); r.put("found", false); r.put("denied", true); call.resolve(r); }
    }

    private void doFind(PluginCall call) {
        String name = call.getString("name", "").trim();
        JSObject r = new JSObject(); r.put("found", false);
        if (name.isEmpty()) { call.resolve(r); return; }
        try (Cursor c = ctx().getContentResolver().query(
                ContactsContract.CommonDataKinds.Phone.CONTENT_URI,
                new String[] { ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME, ContactsContract.CommonDataKinds.Phone.NUMBER },
                ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME + " LIKE ?",
                new String[] { "%" + name + "%" }, ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME + " ASC")) {
            String want = norm(name); String bestN = null, bestNum = null; int bestScore = -1;
            while (c != null && c.moveToNext()) {
                String n = c.getString(0), num = c.getString(1);
                int s = norm(n).equals(want) ? 3 : norm(n).startsWith(want) ? 2 : 1;
                if (s > bestScore) { bestScore = s; bestN = n; bestNum = num; }
            }
            if (bestNum != null) { r.put("found", true); r.put("name", bestN); r.put("number", bestNum); }
        } catch (Exception e) { /* not found */ }
        call.resolve(r);
    }

    /** Starts a phone call (direct when the Call permission is granted, otherwise opens the dialer filled in). */
    @PluginMethod
    public void call(PluginCall call) {
        String number = call.getString("number", "");
        if (number.isEmpty()) { done(call, false, "No number."); return; }
        if (getPermissionState("call") != PermissionState.GRANTED) { requestPermissionForAlias("call", call, "callPerm"); return; }
        doCall(call, true);
    }

    @PermissionCallback
    private void callPerm(PluginCall call) { doCall(call, getPermissionState("call") == PermissionState.GRANTED); }

    private void doCall(PluginCall call, boolean direct) {
        Uri tel = Uri.fromParts("tel", call.getString("number", ""), null);
        boolean ok = launch(new Intent(direct ? Intent.ACTION_CALL : Intent.ACTION_DIAL, tel));
        done(call, ok, ok ? null : "I couldn't start the call.");
    }

    /** Opens the messages app with the text ready to send (you tap Send). */
    @PluginMethod
    public void sms(PluginCall call) {
        Intent i = new Intent(Intent.ACTION_SENDTO, Uri.parse("smsto:" + Uri.encode(call.getString("number", ""))));
        i.putExtra("sms_body", call.getString("body", ""));
        boolean ok = launch(i);
        done(call, ok, ok ? null : "I couldn't open messages.");
    }

    @PluginMethod
    public void alarm(PluginCall call) {
        Intent i = new Intent(AlarmClock.ACTION_SET_ALARM)
            .putExtra(AlarmClock.EXTRA_HOUR, call.getInt("hour", 7))
            .putExtra(AlarmClock.EXTRA_MINUTES, call.getInt("minutes", 0))
            .putExtra(AlarmClock.EXTRA_MESSAGE, call.getString("label", "Aurora alarm"))
            .putExtra(AlarmClock.EXTRA_SKIP_UI, true);
        boolean ok = launch(i);
        done(call, ok, ok ? null : "I couldn't set the alarm.");
    }

    @PluginMethod
    public void timer(PluginCall call) {
        Intent i = new Intent(AlarmClock.ACTION_SET_TIMER)
            .putExtra(AlarmClock.EXTRA_LENGTH, call.getInt("seconds", 60))
            .putExtra(AlarmClock.EXTRA_MESSAGE, call.getString("label", "Aurora timer"))
            .putExtra(AlarmClock.EXTRA_SKIP_UI, true);
        boolean ok = launch(i);
        done(call, ok, ok ? null : "I couldn't set the timer.");
    }

    @PluginMethod
    public void flashlight(PluginCall call) {
        boolean on = Boolean.TRUE.equals(call.getBoolean("on", true));
        try {
            CameraManager cm = (CameraManager) ctx().getSystemService(Context.CAMERA_SERVICE);
            for (String id : cm.getCameraIdList()) {
                Boolean flash = cm.getCameraCharacteristics(id).get(CameraCharacteristics.FLASH_INFO_AVAILABLE);
                if (Boolean.TRUE.equals(flash)) { cm.setTorchMode(id, on); done(call, true, null); return; }
            }
            done(call, false, "This phone has no flashlight.");
        } catch (Exception e) { done(call, false, "I couldn't use the flashlight."); }
    }

    /** action: up | down | max | mute | unmute | set (with level 0-100) */
    @PluginMethod
    public void volume(PluginCall call) {
        AudioManager am = (AudioManager) ctx().getSystemService(Context.AUDIO_SERVICE);
        String a = call.getString("action", "up");
        int max = am.getStreamMaxVolume(AudioManager.STREAM_MUSIC);
        try {
            switch (a) {
                case "down": am.adjustStreamVolume(AudioManager.STREAM_MUSIC, AudioManager.ADJUST_LOWER, AudioManager.FLAG_SHOW_UI); break;
                case "max": am.setStreamVolume(AudioManager.STREAM_MUSIC, max, AudioManager.FLAG_SHOW_UI); break;
                case "mute": am.adjustStreamVolume(AudioManager.STREAM_MUSIC, AudioManager.ADJUST_MUTE, AudioManager.FLAG_SHOW_UI); break;
                case "unmute": am.adjustStreamVolume(AudioManager.STREAM_MUSIC, AudioManager.ADJUST_UNMUTE, AudioManager.FLAG_SHOW_UI); break;
                case "set": {
                    int lvl = Math.max(0, Math.min(100, call.getInt("level", 50)));
                    am.setStreamVolume(AudioManager.STREAM_MUSIC, Math.round(max * lvl / 100f), AudioManager.FLAG_SHOW_UI); break;
                }
                default: am.adjustStreamVolume(AudioManager.STREAM_MUSIC, AudioManager.ADJUST_RAISE, AudioManager.FLAG_SHOW_UI);
            }
            done(call, true, null);
        } catch (Exception e) { done(call, false, "I couldn't change the volume."); }
    }

    @PluginMethod
    public void settings(PluginCall call) {
        String p = call.getString("page", "");
        String action;
        switch (p) {
            case "wifi": action = Settings.ACTION_WIFI_SETTINGS; break;
            case "bluetooth": action = Settings.ACTION_BLUETOOTH_SETTINGS; break;
            case "display": action = Settings.ACTION_DISPLAY_SETTINGS; break;
            case "sound": action = Settings.ACTION_SOUND_SETTINGS; break;
            case "battery": action = Settings.ACTION_BATTERY_SAVER_SETTINGS; break;
            case "location": action = Settings.ACTION_LOCATION_SOURCE_SETTINGS; break;
            case "airplane": action = Settings.ACTION_AIRPLANE_MODE_SETTINGS; break;
            case "apps": action = Settings.ACTION_APPLICATION_SETTINGS; break;
            case "accessibility": action = Settings.ACTION_ACCESSIBILITY_SETTINGS; break;
            default: action = Settings.ACTION_SETTINGS;
        }
        boolean ok = launch(new Intent(action));
        done(call, ok, ok ? null : "I couldn't open settings.");
    }

    /** Turn-by-turn directions in Google Maps (or any maps app). */
    @PluginMethod
    public void navigateTo(PluginCall call) {
        String q = call.getString("query", "");
        Intent nav = new Intent(Intent.ACTION_VIEW, Uri.parse("google.navigation:q=" + Uri.encode(q)));
        boolean ok = launch(nav);
        if (!ok) ok = launch(new Intent(Intent.ACTION_VIEW, Uri.parse("geo:0,0?q=" + Uri.encode(q))));
        done(call, ok, ok ? null : "I couldn't open maps.");
    }

    @PluginMethod
    public void battery(PluginCall call) {
        Intent b = ctx().registerReceiver(null, new android.content.IntentFilter(Intent.ACTION_BATTERY_CHANGED));
        JSObject r = new JSObject();
        if (b != null) {
            int level = b.getIntExtra(BatteryManager.EXTRA_LEVEL, -1), scale = b.getIntExtra(BatteryManager.EXTRA_SCALE, 100);
            int status = b.getIntExtra(BatteryManager.EXTRA_STATUS, -1);
            r.put("level", scale > 0 ? Math.round(level * 100f / scale) : level);
            r.put("charging", status == BatteryManager.BATTERY_STATUS_CHARGING || status == BatteryManager.BATTERY_STATUS_FULL);
        }
        call.resolve(r);
    }

    // ---- Accessibility (tap / type / scroll / read in other apps) ----
    @PluginMethod
    public void a11yStatus(PluginCall call) {
        JSObject r = new JSObject();
        r.put("enabled", AuroraAccessibilityService.enabled());
        call.resolve(r);
    }

    @PluginMethod
    public void openA11ySettings(PluginCall call) {
        done(call, launch(new Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS)), null);
    }

    @PluginMethod
    public void a11y(PluginCall call) {
        AuroraAccessibilityService s = AuroraAccessibilityService.instance;
        if (s == null) { JSObject r = new JSObject(); r.put("ok", false); r.put("needsSetup", true); r.put("message", "Switch on Aurora in Accessibility settings first."); call.resolve(r); return; }
        String kind = call.getString("kind", "");
        String text = call.getString("text", "");
        int afterMs = call.getInt("afterMs", 0);
        if (afterMs > 0 && !"read".equals(kind)) {
            // Queued natively so it still runs after Aurora's app has gone to the background (e.g. "open WhatsApp then tap search").
            final String k = kind, tx = text, dir = call.getString("direction", "down");
            new android.os.Handler(android.os.Looper.getMainLooper()).postDelayed(() -> {
                AuroraAccessibilityService svc = AuroraAccessibilityService.instance;
                if (svc == null) return;
                switch (k) {
                    case "tap": svc.tap(tx); break;
                    case "type": svc.typeText(tx); break;
                    case "scroll": svc.scroll("down".equals(dir)); break;
                    default: svc.global(k);
                }
            }, afterMs);
            done(call, true, null);
            return;
        }
        boolean ok;
        switch (kind) {
            case "tap": ok = s.tap(text); break;
            case "type": ok = s.typeText(text); break;
            case "scroll": ok = s.scroll("down".equals(call.getString("direction", "down"))); break;
            case "read": {
                String t = s.readScreen();
                JSObject r = new JSObject(); r.put("ok", !t.isEmpty()); r.put("text", t); call.resolve(r); return;
            }
            default: ok = s.global(kind);
        }
        done(call, ok, ok ? null : "tap".equals(kind) ? "I couldn't find " + text + " on the screen." : "I couldn't do that here.");
    }

    /** True once if Android opened us as the digital assistant (long-press home, power button, corner swipe). */
    @PluginMethod
    public void consumeAssist(PluginCall call) {
        JSObject r = new JSObject();
        r.put("pending", MainActivity.assistPending);
        MainActivity.assistPending = false;
        if (MainActivity.pendingPath != null) { r.put("path", MainActivity.pendingPath); MainActivity.pendingPath = null; }
        if (AuroraWakeService.pendingWake != null) { r.put("wake", AuroraWakeService.pendingWake); AuroraWakeService.pendingWake = null; }
        call.resolve(r);
    }

    @PluginMethod
    public void openAssistantSettings(PluginCall call) {
        done(call, launch(new Intent(Settings.ACTION_VOICE_INPUT_SETTINGS)) || launch(new Intent(Settings.ACTION_MANAGE_DEFAULT_APPS_SETTINGS)), null);
    }

    /* ---------- Aurora's own ears: reports when the mic is really ready, every partial word, and the real error ---------- */
    private SpeechRecognizer ears;
    private long lastLevel = 0;

    private static String errName(int e) {
        switch (e) {
            case SpeechRecognizer.ERROR_NO_MATCH: return "no-match";
            case SpeechRecognizer.ERROR_SPEECH_TIMEOUT: return "speech-timeout";
            case SpeechRecognizer.ERROR_RECOGNIZER_BUSY: return "busy";
            case SpeechRecognizer.ERROR_CLIENT: return "client";
            case SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS: return "not-allowed";
            case SpeechRecognizer.ERROR_AUDIO: return "audio-capture";
            case SpeechRecognizer.ERROR_NETWORK: case SpeechRecognizer.ERROR_NETWORK_TIMEOUT: return "network";
            case SpeechRecognizer.ERROR_SERVER: return "server";
            default: return "error-" + e;
        }
    }

    private void emitListen(String type, String key, Object value) {
        JSObject o = new JSObject();
        o.put("type", type);
        if (key != null) o.put(key, value);
        notifyListeners("auroraListen", o);
    }

    private void dropEars() {
        if (ears != null) { try { ears.cancel(); ears.destroy(); } catch (RuntimeException ignored) { } ears = null; }
    }

    @PluginMethod
    public void listenStart(PluginCall call) {
        final String lang = call.getString("lang", "en-US");
        if (getActivity() == null) { call.reject("no-activity"); return; }
        if (getContext().checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            // ask for the microphone ourselves, then carry on listening once it is granted
            requestPermissionForAlias("mic", call, "micPerm");
            return;
        }
        AuroraWakeService.pauseNow();
        getActivity().runOnUiThread(() -> {
            try {
                dropEars();
                if (!SpeechRecognizer.isRecognitionAvailable(getContext())) { call.reject("no-service"); return; }
                if (getContext().checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) { call.reject("not-allowed"); return; }
                ears = SpeechRecognizer.createSpeechRecognizer(getActivity());
                final SpeechRecognizer mine = ears;
                ears.setRecognitionListener(new RecognitionListener() {
                    @Override public void onReadyForSpeech(Bundle p) { if (ears == mine) emitListen("ready", null, null); }
                    @Override public void onBeginningOfSpeech() { if (ears == mine) emitListen("begin", null, null); }
                    @Override public void onRmsChanged(float v) {
                        long now = System.currentTimeMillis();
                        if (ears == mine && now - lastLevel > 90) { lastLevel = now; emitListen("level", "value", Math.max(0f, Math.min(1f, (v + 2f) / 12f))); }
                    }
                    @Override public void onBufferReceived(byte[] b) { }
                    @Override public void onEndOfSpeech() { }
                    @Override public void onEvent(int t, Bundle p) { }
                    @Override public void onPartialResults(Bundle r) {
                        ArrayList<String> m = r.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
                        if (ears == mine && m != null && !m.isEmpty() && m.get(0) != null && !m.get(0).isEmpty()) emitListen("partial", "text", m.get(0));
                    }
                    @Override public void onResults(Bundle r) {
                        if (ears != mine) return;
                        ArrayList<String> m = r.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
                        emitListen("final", "text", m != null && !m.isEmpty() && m.get(0) != null ? m.get(0) : "");
                    }
                    @Override public void onError(int e) { if (ears == mine) emitListen("error", "code", errName(e)); }
                });
                Intent i = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
                i.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
                i.putExtra(RecognizerIntent.EXTRA_LANGUAGE, lang);
                i.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true);
                i.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1);
                i.putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, getContext().getPackageName());
                i.putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS, 850L);
                i.putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_POSSIBLY_COMPLETE_SILENCE_LENGTH_MILLIS, 700L);
                ears.startListening(i);
                call.resolve();
            } catch (RuntimeException ex) { call.reject("start-failed: " + ex.getMessage()); }
        });
    }

    /** Stop listening and deliver what was heard so far. */
    @PluginMethod
    public void listenStop(PluginCall call) {
        if (getActivity() != null) getActivity().runOnUiThread(() -> { if (ears != null) { try { ears.stopListening(); } catch (RuntimeException ignored) { } } });
        call.resolve();
    }

    /** Stop listening and throw away what was heard. */
    @PluginMethod
    public void listenCancel(PluginCall call) {
        if (getActivity() != null) getActivity().runOnUiThread(this::dropEars);
        call.resolve();
    }

    @Override
    protected void handleOnDestroy() { dropEars(); super.handleOnDestroy(); }

    /** The assistant page has drawn Aurora: remove the native placeholder orb. */
    @PluginMethod
    public void assistantReady(PluginCall call) {
        final AssistantActivity a = AssistantActivity.current;
        if (a != null) a.runOnUiThread(a::webReady);
        call.resolve();
    }

    /** Closes the see-through assistant window. */
    @PluginMethod
    public void closeAssistant(PluginCall call) {
        // keepAlive: music is playing from the overlay, so hide it instead of closing (closing would stop the song)
        if (getActivity() != null) { if (call.getBoolean("keepAlive", false)) getActivity().moveTaskToBack(true); else getActivity().finish(); }
        call.resolve();
    }

    /** From the assistant window: open the full Primegram app at a page, then close the overlay. */
    @PluginMethod
    public void openPrimegram(PluginCall call) {
        String path = call.getString("path", "/");
        unlockIfLocked();
        Intent i = new Intent(getContext(), MainActivity.class);
        i.putExtra("aurora_path", path.startsWith("/") ? path : "/");
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        getContext().startActivity(i);
        if (getActivity() != null) getActivity().finish();
        call.resolve();
    }

    /** Opens WhatsApp on a chat with the message typed in. With Accessibility on, Aurora also taps Send. */
    @PluginMethod
    public void whatsapp(PluginCall call) {
        String raw = call.getString("number", "");
        String iso = "KE";
        try {
            android.telephony.TelephonyManager tm = (android.telephony.TelephonyManager) ctx().getSystemService(Context.TELEPHONY_SERVICE);
            if (tm != null && tm.getSimCountryIso() != null && !tm.getSimCountryIso().isEmpty()) iso = tm.getSimCountryIso().toUpperCase(Locale.ROOT);
        } catch (RuntimeException ignored) { }
        String e164 = android.telephony.PhoneNumberUtils.formatNumberToE164(raw, iso);
        String digits = (e164 != null ? e164 : raw).replaceAll("[^0-9]", "");
        if (digits.length() < 7) { done(call, false, "That number doesn't look right for WhatsApp."); return; }
        Uri u = Uri.parse("https://api.whatsapp.com/send?phone=" + digits + "&text=" + Uri.encode(call.getString("body", "")));
        boolean ok = false;
        for (String pkg : new String[] { "com.whatsapp", "com.whatsapp.w4b" }) {
            Intent i = new Intent(Intent.ACTION_VIEW, u).setPackage(pkg);
            if (launch(i)) { ok = true; break; }
        }
        if (!ok) { done(call, false, "WhatsApp isn't installed."); return; }
        boolean autoSend = call.getBoolean("send", false) && AuroraAccessibilityService.enabled();
        if (autoSend) {
            new android.os.Handler(android.os.Looper.getMainLooper()).postDelayed(() -> {
                AuroraAccessibilityService svc = AuroraAccessibilityService.instance;
                if (svc != null) svc.tap("send");
            }, 3500);
        }
        JSObject r = new JSObject(); r.put("ok", true); r.put("sent", autoSend); call.resolve(r);
    }

    /** Puts an "Ask Aurora" icon on the home screen (the launcher asks you to confirm). */
    @PluginMethod
    public void pinShortcut(PluginCall call) {
        if (android.os.Build.VERSION.SDK_INT < 26) { done(call, false, "Long-press the Primegram icon and drag out Ask Aurora."); return; }
        android.content.pm.ShortcutManager sm = ctx().getSystemService(android.content.pm.ShortcutManager.class);
        if (sm == null || !sm.isRequestPinShortcutSupported()) { done(call, false, "Your launcher doesn't allow adding shortcuts. Long-press the Primegram icon instead."); return; }
        Intent i = new Intent(ctx(), AssistantActivity.class).setAction(MainActivity.ACTION_AURORA_ASSIST);
        android.content.pm.ShortcutInfo info = new android.content.pm.ShortcutInfo.Builder(ctx(), "ask_aurora_pin")
            .setShortLabel("Aurora").setLongLabel("Ask Aurora")
            .setIcon(android.graphics.drawable.Icon.createWithResource(ctx(), R.drawable.aurora_orb))
            .setIntent(i).build();
        done(call, sm.requestPinShortcut(info, null), null);
    }

    /** Opens the quick-settings tile picker (Android 13+) or explains where to add the tile. */
    @PluginMethod
    public void addTile(PluginCall call) {
        if (android.os.Build.VERSION.SDK_INT >= 33) {
            android.app.StatusBarManager sbm = ctx().getSystemService(android.app.StatusBarManager.class);
            if (sbm != null) {
                sbm.requestAddTileService(new android.content.ComponentName(ctx(), AuroraTileService.class), "Aurora",
                    android.graphics.drawable.Icon.createWithResource(ctx(), R.drawable.ic_aurora_tile), ctx().getMainExecutor(), (res) -> { });
                done(call, true, null);
                return;
            }
        }
        done(call, false, "Pull down quick settings, tap the pencil (edit) button and drag the Aurora tile in.");
    }

    /** "Hey Aurora" while Primegram is open: Aurora's own offline keyword spotter (no Google speech service). */
    private VoskWake inAppWake;

    @PluginMethod
    public void wakeStart(PluginCall call) {
        if (getContext().checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) { call.reject("not-allowed"); return; }
        if (inAppWake == null) inAppWake = new VoskWake(getContext(), new VoskWake.Listener() {
            @Override public void onWake() { notifyListeners("auroraWake", new JSObject()); }
            @Override public void onStatus(String t) { JSObject o = new JSObject(); o.put("status", t); notifyListeners("auroraWakeStatus", o); }
        });
        inAppWake.start(); // safe to repeat: downloads the small model once, then listens
        JSObject r = new JSObject();
        r.put("listening", inAppWake.running());
        r.put("downloading", inAppWake.busy());
        call.resolve(r);
    }

    @PluginMethod
    public void wakeStop(PluginCall call) {
        VoskWake w = inAppWake;
        if (w != null) new Thread(w::stop, "aurora-wake-stop").start(); // stop() waits for the mic to close
        call.resolve();
    }

    @PluginMethod
    public void getAlwaysListen(PluginCall call) {
        JSObject r = new JSObject(); r.put("on", AuroraWakeService.enabled(ctx())); r.put("running", AuroraWakeService.running); call.resolve(r);
    }

    @PluginMethod
    public void setAlwaysListen(PluginCall call) {
        boolean on = call.getBoolean("on", false);
        try { AuroraWakeService.setEnabled(ctx(), on); done(call, true, null); }
        catch (RuntimeException e) { done(call, false, "Android didn't allow it: " + e.getMessage()); }
    }

    /**
     * Shares a photo, video or audio file to WhatsApp (Chats or Status) or any app. The file comes either as base64
     * `data` (made in the app, e.g. a watermarked image) or a public `url` that is downloaded here first.
     */
    @PluginMethod
    public void shareFile(PluginCall call) {
        final String data = call.getString("data", null);
        final String url = call.getString("url", null);
        final String name = call.getString("name", "primegram").replaceAll("[^A-Za-z0-9._-]", "_");
        final String mime = call.getString("mime", "image/png");
        final String text = call.getString("text", "");
        final String app = call.getString("app", "any");
        new Thread(() -> {
            try {
                java.io.File dir = new java.io.File(ctx().getCacheDir(), "share");
                if (!dir.exists()) dir.mkdirs();
                java.io.File f = new java.io.File(dir, name);
                try (java.io.OutputStream out = new java.io.FileOutputStream(f)) {
                    if (data != null) {
                        out.write(android.util.Base64.decode(data, android.util.Base64.DEFAULT));
                    } else if (url != null && url.startsWith("https://")) {
                        java.net.HttpURLConnection c = (java.net.HttpURLConnection) new java.net.URL(url).openConnection();
                        c.setConnectTimeout(15000); c.setReadTimeout(60000);
                        try (java.io.InputStream in = c.getInputStream()) {
                            byte[] buf = new byte[65536]; int n; long total = 0;
                            while ((n = in.read(buf)) > 0) { out.write(buf, 0, n); total += n; if (total > 100L * 1024 * 1024) throw new java.io.IOException("too large"); }
                        }
                    } else throw new java.io.IOException("nothing to share");
                }
                Uri uri = androidx.core.content.FileProvider.getUriForFile(ctx(), "com.primegram.app.fileprovider", f);
                Intent send = new Intent(Intent.ACTION_SEND).setType(mime)
                    .putExtra(Intent.EXTRA_STREAM, uri).putExtra(Intent.EXTRA_TEXT, text)
                    .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                boolean ok = false;
                if ("whatsapp".equals(app)) {
                    for (String pkg : new String[] { "com.whatsapp", "com.whatsapp.w4b" }) {
                        try { ctx().startActivity(new Intent(send).setPackage(pkg).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); ok = true; break; }
                        catch (ActivityNotFoundException ignored) { }
                    }
                }
                if (!ok) {
                    Intent chooser = Intent.createChooser(send, "Share with").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    ctx().startActivity(chooser);
                }
                JSObject r = new JSObject(); r.put("ok", true); r.put("app", ok ? "whatsapp" : "chooser"); call.resolve(r);
            } catch (Exception e) {
                JSObject r = new JSObject(); r.put("ok", false); r.put("message", "Couldn't share that file."); call.resolve(r);
            }
        }).start();
    }

    @PermissionCallback
    private void micPerm(PluginCall call) {
        if (getContext().checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) listenStart(call);
        else call.reject("not-allowed");
    }

    /** Google's own voice-input screen (RecognizerIntent): Google's app holds the mic, so it works even when ours can't. */
    @PluginMethod
    public void googleListen(PluginCall call) {
        try {
            AuroraWakeService.pauseNow();
            Intent i = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
            i.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
            i.putExtra(RecognizerIntent.EXTRA_LANGUAGE, call.getString("lang", "en-US"));
            i.putExtra(RecognizerIntent.EXTRA_PROMPT, "Talk to Aurora");
            i.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1);
            startActivityForResult(call, i, "googleListenDone");
        } catch (ActivityNotFoundException e) {
            call.reject("no-service");
        } catch (Exception e) {
            call.reject("start-failed");
        }
    }

    @ActivityCallback
    private void googleListenDone(PluginCall call, ActivityResult result) {
        if (call == null) return;
        JSObject o = new JSObject();
        String text = "";
        if (result.getResultCode() == android.app.Activity.RESULT_OK && result.getData() != null) {
            ArrayList<String> r = result.getData().getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS);
            if (r != null && !r.isEmpty()) text = r.get(0);
        }
        o.put("text", text);
        call.resolve(o);
    }

    /** Puts Android's audio back to normal playback (a web mic can leave the phone in "call" mode, which makes replies quiet or silent). */
    @PluginMethod
    public void audioReset(PluginCall call) {
        try {
            AudioManager am = (AudioManager) getContext().getSystemService(Context.AUDIO_SERVICE);
            if (am != null) {
                am.setMode(AudioManager.MODE_NORMAL);
                am.setSpeakerphoneOn(false);
                am.setMicrophoneMute(false);
            }
        } catch (Exception ignored) { }
        call.resolve();
    }

    /** Whether Primegram may "display over other apps" (needed to open Aurora hands-free from "Hey Aurora"). */
    @PluginMethod
    public void overlayStatus(PluginCall call) {
        JSObject o = new JSObject();
        o.put("granted", android.os.Build.VERSION.SDK_INT < 23 || Settings.canDrawOverlays(getContext()));
        call.resolve(o);
    }

    @PluginMethod
    public void overlaySettings(PluginCall call) {
        try {
            Intent i = new Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:" + getContext().getPackageName())).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(i);
        } catch (Exception ignored) { }
        call.resolve();
    }

    private final BargeIn barge = new BargeIn();

    /** Starts listening for the person talking over Aurora (echo-cancelled). Fires "auroraBarge" once. */
    @PluginMethod
    public void bargeStart(PluginCall call) {
        if (getContext().checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) { call.resolve(); return; }
        barge.start(() -> notifyListeners("auroraBarge", new JSObject()));
        call.resolve();
    }

    @PluginMethod
    public void bargeStop(PluginCall call) { barge.stop(); call.resolve(); }

    /** Whether Android may keep Primegram's assistant running in the background (battery optimisation off for it). */
    @PluginMethod
    public void batteryStatus(PluginCall call) {
        JSObject o = new JSObject();
        try {
            android.os.PowerManager pm = (android.os.PowerManager) getContext().getSystemService(Context.POWER_SERVICE);
            o.put("unrestricted", android.os.Build.VERSION.SDK_INT < 23 || (pm != null && pm.isIgnoringBatteryOptimizations(getContext().getPackageName())));
        } catch (Exception e) { o.put("unrestricted", true); }
        call.resolve(o);
    }

    @PluginMethod
    public void batteryRequest(PluginCall call) {
        try {
            Intent i = new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:" + getContext().getPackageName())).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(i);
        } catch (Exception e) {
            try { getContext().startActivity(new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); } catch (Exception ignored) { }
        }
        call.resolve();
    }
}
