package com.jamddmaj.ai;

import android.Manifest;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Build;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.ArrayList;
import java.util.Collections;

/** Starts and stops the Android foreground service that keeps voice mode alive. */
@CapacitorPlugin(name = "VoiceBackground")
public class VoiceBackgroundPlugin extends Plugin {
    private VoiceSpeechMonitor speechMonitor;
    private int monitorGeneration = 0;
    private ContinuousVoiceInput continuousVoiceInput;
    private PluginCall pendingContinuousVoiceCall;

    @PluginMethod
    public void start(PluginCall call) {
        JSObject result = new JSObject();
        boolean microphoneAllowed = Build.VERSION.SDK_INT < Build.VERSION_CODES.M
            || ContextCompat.checkSelfPermission(getContext(), Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED;
        if (!microphoneAllowed) {
            result.put("started", false);
            result.put("reason", "microphone-permission");
            call.resolve(result);
            return;
        }
        if (VoiceBackgroundService.isRunning()) {
            result.put("started", true);
            result.put("running", true);
            call.resolve(result);
            return;
        }
        try {
            Intent intent = new Intent(getContext(), VoiceBackgroundService.class);
            intent.setAction(VoiceBackgroundService.ACTION_START);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                ContextCompat.startForegroundService(getContext(), intent);
            } else {
                getContext().startService(intent);
            }
            result.put("started", true);
            call.resolve(result);
        } catch (Exception error) {
            call.reject("No se pudo iniciar el modo voz en segundo plano: " + error.getMessage());
        }
    }

    @PluginMethod
    public void stop(PluginCall call) {
        try {
            PluginCall pending = pendingContinuousVoiceCall;
            pendingContinuousVoiceCall = null;
            stopContinuousVoiceInputInternal();
            if (pending != null) pending.reject("aborted");
            getContext().stopService(new Intent(getContext(), VoiceBackgroundService.class));
            JSObject result = new JSObject();
            result.put("stopped", true);
            call.resolve(result);
        } catch (Exception error) {
            call.reject("No se pudo detener el modo voz en segundo plano: " + error.getMessage());
        }
    }

    @PluginMethod
    public void status(PluginCall call) {
        JSObject result = new JSObject();
        boolean microphoneAllowed = Build.VERSION.SDK_INT < Build.VERSION_CODES.M
            || ContextCompat.checkSelfPermission(getContext(), Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED;
        result.put("running", VoiceBackgroundService.isRunning());
        result.put("microphonePermission", microphoneAllowed);
        call.resolve(result);
    }

    @PluginMethod
    public void logVoiceDebug(PluginCall call) {
        String event = call.getString("event", "");
        String data = call.getString("data", "");
        android.util.Log.i("JamdVoiceDebug", event + " " + data);
        call.resolve();
    }

    @PluginMethod
    public void continuousVoiceInputAvailable(PluginCall call) {
        boolean microphoneAllowed = Build.VERSION.SDK_INT < Build.VERSION_CODES.M
            || ContextCompat.checkSelfPermission(getContext(), Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED;
        boolean onDevice = ContinuousVoiceInput.isSupported(getContext());
        JSObject result = new JSObject();
        result.put("available", microphoneAllowed && onDevice);
        result.put("reason", !microphoneAllowed
            ? "microphone-permission"
            : onDevice ? "ready" : "on-device-unavailable");
        call.resolve(result);
    }

    @PluginMethod
    public void startContinuousVoiceInput(PluginCall call) {
        if (pendingContinuousVoiceCall != null) {
            call.reject("busy");
            return;
        }
        boolean microphoneAllowed = Build.VERSION.SDK_INT < Build.VERSION_CODES.M
            || ContextCompat.checkSelfPermission(getContext(), Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED;
        if (!microphoneAllowed) {
            call.reject("not-allowed");
            return;
        }
        if (!ContinuousVoiceInput.isSupported(getContext())) {
            call.reject("unsupported");
            return;
        }
        final PluginCall pending = call;
        stopContinuousVoiceInputInternal();
        ContinuousVoiceInput.Listener listener = new ContinuousVoiceInput.Listener() {
            @Override
            public void onTranscript(String text) {
                if (pendingContinuousVoiceCall != pending) return;
                pendingContinuousVoiceCall = null;
                stopContinuousVoiceInputInternal();
                JSObject result = new JSObject();
                result.put("status", "success");
                result.put("matches", new JSArray(Collections.singletonList(text)));
                pending.resolve(result);
            }

            @Override
            public void onError(String message) {
                if (pendingContinuousVoiceCall != pending) return;
                pendingContinuousVoiceCall = null;
                stopContinuousVoiceInputInternal();
                pending.reject(message == null || message.isEmpty() ? "audio-capture" : message);
            }
        };
        ContinuousVoiceInput engine = new ContinuousVoiceInput(getContext(), listener);
        pendingContinuousVoiceCall = pending;
        continuousVoiceInput = engine;
        boolean wakeRequired = Boolean.TRUE.equals(call.getBoolean("wakeRequired", false));
        int followUpMs = Math.max(0, Math.min(call.getInt("followUpMs", 0), 15000));
        ArrayList<String> wakePhrases = new ArrayList<>();
        JSArray phraseArray = call.getArray("wakePhrases");
        if (phraseArray != null) {
            for (int index = 0; index < phraseArray.length(); index += 1) {
                try {
                    String phrase = phraseArray.getString(index);
                    if (phrase != null && !phrase.trim().isEmpty()) wakePhrases.add(phrase.trim());
                } catch (Exception ignored) {}
            }
        }
        if (!engine.start(
            call.getString("language", "en-US"),
            wakePhrases.toArray(new String[0]),
            wakeRequired,
            followUpMs
        )) {
            pendingContinuousVoiceCall = null;
            continuousVoiceInput = null;
            engine.stop();
            call.reject("audio-capture");
        }
    }

    @PluginMethod
    public void stopContinuousVoiceInput(PluginCall call) {
        PluginCall pending = pendingContinuousVoiceCall;
        pendingContinuousVoiceCall = null;
        stopContinuousVoiceInputInternal();
        if (pending != null) pending.reject("aborted");
        JSObject result = new JSObject();
        result.put("stopped", true);
        call.resolve(result);
    }

    private void stopContinuousVoiceInputInternal() {
        ContinuousVoiceInput engine = continuousVoiceInput;
        continuousVoiceInput = null;
        if (engine != null) engine.stop();
    }

    @PluginMethod
    public void startVoiceBargeMonitor(PluginCall call) {
        JSObject result = new JSObject();
        boolean microphoneAllowed = Build.VERSION.SDK_INT < Build.VERSION_CODES.M
            || ContextCompat.checkSelfPermission(getContext(), Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED;
        if (!microphoneAllowed) {
            result.put("started", false);
            result.put("reason", "microphone-permission");
            call.resolve(result);
            return;
        }
        int generation = call.getInt("generation", 0);
        try {
            if (speechMonitor != null) {
                speechMonitor.stop();
                speechMonitor = null;
            }
            final int requestedGeneration = generation;
            VoiceSpeechMonitor monitor = new VoiceSpeechMonitor((rms, baseline, threshold) -> {
                JSObject data = new JSObject();
                data.put("generation", requestedGeneration);
                data.put("rms", Math.round(rms));
                data.put("baseline", Math.round(baseline));
                data.put("threshold", Math.round(threshold));
                notifyListeners("speechDetected", data);
            });
            boolean started = monitor.start(getContext());
            if (!started) {
                monitor.stop();
                result.put("started", false);
                result.put("reason", "monitor-unavailable");
                call.resolve(result);
                return;
            }
            speechMonitor = monitor;
            monitorGeneration = generation;
            result.put("started", true);
            call.resolve(result);
        } catch (Exception error) {
            call.reject("No se pudo iniciar el monitoreo de voz: " + error.getMessage());
        }
    }

    @PluginMethod
    public void markVoiceBargePlaybackStarted(PluginCall call) {
        JSObject result = new JSObject();
        int generation = call.getInt("generation", -1);
        if (speechMonitor != null && (generation < 0 || generation == monitorGeneration)) {
            speechMonitor.markPlaybackStarted();
            result.put("marked", true);
        } else {
            result.put("marked", false);
        }
        call.resolve(result);
    }

    @PluginMethod
    public void stopVoiceBargeMonitor(PluginCall call) {
        try {
            if (speechMonitor != null) {
                speechMonitor.stop();
                speechMonitor = null;
            }
            JSObject result = new JSObject();
            result.put("stopped", true);
            call.resolve(result);
        } catch (Exception error) {
            call.reject("No se pudo detener el monitoreo de voz: " + error.getMessage());
        }
    }

    @Override
    protected void handleOnDestroy() {
        PluginCall pending = pendingContinuousVoiceCall;
        pendingContinuousVoiceCall = null;
        stopContinuousVoiceInputInternal();
        if (pending != null) pending.reject("aborted");
        if (speechMonitor != null) {
            speechMonitor.stop();
            speechMonitor = null;
        }
        super.handleOnDestroy();
    }
}
