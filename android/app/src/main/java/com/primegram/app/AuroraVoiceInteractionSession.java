package com.primegram.app;

import android.content.Context;
import android.content.Intent;
import android.os.Bundle;
import android.service.voice.VoiceInteractionSession;

/** Runs when the user invokes the assistant (home-button long press, power-button hold or corner swipe): opens Aurora's voice mode. */
public class AuroraVoiceInteractionSession extends VoiceInteractionSession {
    public AuroraVoiceInteractionSession(Context context) { super(context); }

    @Override
    public void onCreate() {
        super.onCreate();
        setUiEnabled(false); // the session's own full-screen window would cover the home screen in grey
    }

    @Override
    public void onShow(Bundle args, int showFlags) {
        super.onShow(args, showFlags);
        Intent i = new Intent(getContext(), AssistantActivity.class);
        i.setAction(MainActivity.ACTION_AURORA_ASSIST);
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        try { startAssistantActivity(i); } catch (RuntimeException e) { getContext().startActivity(i); }
        hide();
    }
}
