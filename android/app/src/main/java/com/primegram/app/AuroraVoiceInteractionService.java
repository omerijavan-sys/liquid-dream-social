package com.primegram.app;

import android.service.voice.VoiceInteractionService;

/** Registers Aurora as a selectable "Default digital assistant app" in Android settings. */
public class AuroraVoiceInteractionService extends VoiceInteractionService {
    static volatile AuroraVoiceInteractionService instance;
    @Override public void onReady() { super.onReady(); instance = this; }
    @Override public void onShutdown() { instance = null; super.onShutdown(); }
}
