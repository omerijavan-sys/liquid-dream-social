package com.primegram.app;

import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.NotificationChannel;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.widget.RemoteViews;
import androidx.annotation.NonNull;
import androidx.core.app.NotificationCompat;
import androidx.core.app.RemoteInput;
import com.capacitorjs.plugins.pushnotifications.MessagingService;
import com.google.firebase.messaging.RemoteMessage;
import java.util.Map;
import org.json.JSONArray;

/**
 * Message pushes arrive as data-only FCM messages. When the app is not on screen we draw the notification
 * ourselves so it can carry a Reply box and two AI-suggested one-tap replies.
 */
public class NotifyService extends MessagingService {
    @Override
    public void onMessageReceived(@NonNull RemoteMessage msg) {
        Map<String, String> d = msg.getData();
        String type = d.get("type");
        boolean ours = d.get("body") != null && d.get("title") != null && ("message".equals(type) || "group".equals(type) || "call".equals(type) || "activity".equals(type));
        if (!ours || MainActivity.isForeground()) { super.onMessageReceived(msg); return; }
        if ("call".equals(type)) showCall(this, d);
        else if ("activity".equals(type)) showActivity(this, d);
        else show(this, d);
    }

    static void ensureChannel(Context c) {
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm.getNotificationChannel("messages") == null) {
                NotificationChannel ch = new NotificationChannel("messages", "Messages", NotificationManager.IMPORTANCE_HIGH);
                ch.setDescription("New message alerts");
                nm.createNotificationChannel(ch);
            }
        }
    }

    /** Opens Primegram on a page (the web app reads it through consumeAssist). */
    static Intent openAt(Context c, String path) {
        Intent open = new Intent(c, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        if (path != null && path.startsWith("/")) open.putExtra("aurora_path", path);
        return open;
    }

    /** Likes, comments, follows, mentions and wallet alerts: shown even when Primegram is completely closed. */
    static void showActivity(Context c, Map<String, String> d) {
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm.getNotificationChannel("activity") == null) {
                NotificationChannel ch = new NotificationChannel("activity", "Likes, comments and follows", NotificationManager.IMPORTANCE_DEFAULT);
                ch.setDescription("Activity on your posts and account");
                nm.createNotificationChannel(ch);
            }
        }
        int nid = idFor(d);
        NotificationCompat.Builder b = new NotificationCompat.Builder(c, "activity")
            .setSmallIcon(R.drawable.ic_stat_primegram)
            .setContentTitle(d.get("title"))
            .setContentText(d.get("body"))
            .setStyle(new NotificationCompat.BigTextStyle().bigText(d.get("body")))
            .setCategory(NotificationCompat.CATEGORY_SOCIAL)
            .setPriority(NotificationCompat.PRIORITY_DEFAULT)
            .setDefaults(NotificationCompat.DEFAULT_ALL)
            .setAutoCancel(true)
            .setContentIntent(PendingIntent.getActivity(c, nid, openAt(c, d.get("url")), PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE));
        ((NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE)).notify(nid, b.build());
    }

    /** Frosted "liquid glass" card shown in place of the stock notification body. */
    static RemoteViews glass(Context c, String label, String title, String body) {
        RemoteViews rv = new RemoteViews(c.getPackageName(), R.layout.notif_glass);
        rv.setTextViewText(R.id.n_label, label);
        rv.setTextViewText(R.id.n_title, title == null ? "Primegram" : title);
        rv.setTextViewText(R.id.n_body, body == null ? "" : body);
        return rv;
    }

    static int idFor(Map<String, String> d) { return (d.get("tag") != null ? d.get("tag") : d.get("title")).hashCode(); }

    /** Incoming call: loud heads-up notification on the calls channel; tapping opens the app where the call rings. */
    static void showCall(Context c, Map<String, String> d) {
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm.getNotificationChannel("calls") == null) {
                NotificationChannel ch = new NotificationChannel("calls", "Incoming calls", NotificationManager.IMPORTANCE_HIGH);
                ch.enableVibration(true); ch.setLockscreenVisibility(android.app.Notification.VISIBILITY_PUBLIC);
                nm.createNotificationChannel(ch);
            }
        }
        int nid = idFor(d);
        Intent open = new Intent(c, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent pi = PendingIntent.getActivity(c, nid, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        NotificationCompat.Builder b = new NotificationCompat.Builder(c, "calls")
            .setSmallIcon(R.drawable.ic_stat_primegram).setContentTitle(d.get("title")).setContentText(d.get("body"))
            .setCategory(NotificationCompat.CATEGORY_CALL).setPriority(NotificationCompat.PRIORITY_MAX)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC).setDefaults(NotificationCompat.DEFAULT_ALL)
            .setContentIntent(pi).setTimeoutAfter(45000).setAutoCancel(true)
            .setStyle(new NotificationCompat.DecoratedCustomViewStyle())
            .setCustomContentView(glass(c, "INCOMING CALL", d.get("title"), d.get("body")))
            .setCustomBigContentView(glass(c, "INCOMING CALL", d.get("title"), d.get("body")));
        Intent answer = new Intent(c, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP).putExtra("call_action", "answer");
        b.addAction(new NotificationCompat.Action.Builder(R.drawable.ic_call_answer, "Answer", PendingIntent.getActivity(c, nid + 7, answer, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE)).build());
        Intent decline = new Intent(c, ReplyReceiver.class).setAction("com.primegram.app.DECLINE." + nid).putExtra("nid", nid).putExtra("decline", true);
        b.addAction(new NotificationCompat.Action.Builder(R.drawable.ic_call_decline, "Decline", PendingIntent.getBroadcast(c, nid + 8, decline, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE)).build());
        ((NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE)).notify(nid, b.build());
    }

    static PendingIntent replyIntent(Context c, Map<String, String> d, int nid, String fixedText, boolean mutable, int code) {
        Intent i = new Intent(c, ReplyReceiver.class);
        i.setAction("com.primegram.app.REPLY." + code + "." + nid);
        i.putExtra("nid", nid);
        i.putExtra("kind", "group".equals(d.get("type")) ? "group" : "dm");
        i.putExtra("to", d.get("sender"));
        i.putExtra("group", d.get("group"));
        i.putExtra("title", d.get("title"));
        i.putExtra("body", d.get("body"));
        if (fixedText != null) i.putExtra("text", fixedText);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT | (mutable ? (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0) : PendingIntent.FLAG_IMMUTABLE);
        return PendingIntent.getBroadcast(c, nid + code, i, flags);
    }

    static void show(Context c, Map<String, String> d) {
        ensureChannel(c);
        int nid = idFor(d);
        NotificationCompat.Builder b = new NotificationCompat.Builder(c, "messages")
            .setSmallIcon(R.drawable.ic_stat_primegram)
            .setContentTitle(d.get("title"))
            .setContentText(d.get("body"))
            .setStyle(new NotificationCompat.DecoratedCustomViewStyle())
            .setCustomContentView(glass(c, "PRIMEGRAM", d.get("title"), d.get("body")))
            .setCustomBigContentView(glass(c, "PRIMEGRAM", d.get("title"), d.get("body")))
            .setCategory(NotificationCompat.CATEGORY_MESSAGE)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setDefaults(NotificationCompat.DEFAULT_ALL)
            .setAutoCancel(true);
        Intent open = openAt(c, "group".equals(d.get("type")) ? "/messages" : d.get("sender") != null ? "/messages?to=" + d.get("sender") : "/messages");
        b.setContentIntent(PendingIntent.getActivity(c, nid, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE));

        RemoteInput ri = new RemoteInput.Builder("reply_text").setLabel("Reply…").build();
        NotificationCompat.Action reply = new NotificationCompat.Action.Builder(0, "Reply", replyIntent(c, d, nid, null, true, 0))
            .addRemoteInput(ri).setAllowGeneratedReplies(true).setSemanticAction(NotificationCompat.Action.SEMANTIC_ACTION_REPLY).build();
        b.addAction(reply);
        try {
            JSONArray s = new JSONArray(d.get("suggestions") == null ? "[]" : d.get("suggestions"));
            for (int k = 0; k < Math.min(2, s.length()); k++) {
                String t = s.optString(k, "").trim();
                if (t.isEmpty()) continue;
                b.addAction(new NotificationCompat.Action.Builder(0, t, replyIntent(c, d, nid, t, false, k + 1)).build());
            }
        } catch (Exception ignored) { }
        ((NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE)).notify(nid, b.build());
    }
}
