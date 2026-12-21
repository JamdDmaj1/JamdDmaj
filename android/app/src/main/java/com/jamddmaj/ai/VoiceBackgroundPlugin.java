package com.jamddmaj.ai;

import android.Manifest;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Build;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** Starts and stops the Android foreground service that keeps voice mode alive. */
@CapacitorPlugin(name = "VoiceBackground")
public class VoiceBackgroundPlugin extends Plugin {
    private VoiceSpeechMonitor speechMonitor;
    private int monitorGeneration = 0;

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
        if (speechMonitor != null) {
            speechMonitor.stop();
            speechMonitor = null;
        }
        super.handleOnDestroy();
    }
}
