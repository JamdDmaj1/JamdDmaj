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
}
