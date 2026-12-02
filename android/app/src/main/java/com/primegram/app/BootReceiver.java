package com.primegram.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.Build;

/**
 * Brings "Hey Aurora" back after the phone restarts or Primegram is updated (only if the person had it switched on).
 * Android 14+ does not let a microphone service start straight from boot, so if it refuses we leave a one-tap notification.
 */
public class BootReceiver extends BroadcastReceiver {
    @Override public void onReceive(Context c, Intent i) {
        String a = i == null ? null : i.getAction();
        if (!Intent.ACTION_BOOT_COMPLETED.equals(a) && !Intent.ACTION_MY_PACKAGE_REPLACED.equals(a)) return;
        if (!AuroraWakeService.enabled(c)) return;
        try { AuroraWakeService.setEnabled(c, true); }
        catch (RuntimeException e) { offer(c); }
    }

    static void offer(Context c) {
        try {
            NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
            if (Build.VERSION.SDK_INT >= 26 && nm.getNotificationChannel("aurora_resume") == null)
                nm.createNotificationChannel(new NotificationChannel("aurora_resume", "Hey Aurora restart", NotificationManager.IMPORTANCE_LOW));
            Intent open = new Intent(c, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            PendingIntent pi = PendingIntent.getActivity(c, 5, open, (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0) | PendingIntent.FLAG_UPDATE_CURRENT);
            Notification.Builder b = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(c, "aurora_resume") : new Notification.Builder(c);
            nm.notify(7732, b.setSmallIcon(R.drawable.ic_stat_primegram).setContentTitle("Tap to turn \"Hey Aurora\" back on")
                .setContentText("Android needs Primegram open once after a restart.").setContentIntent(pi).setAutoCancel(true).build());
        } catch (RuntimeException ignored) { }
    }
}
