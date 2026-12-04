package com.jamddmaj.ai;

import android.content.ContentValues;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;

@CapacitorPlugin(name = "SaveImage")
public class SaveImagePlugin extends Plugin {
    @PluginMethod
    public void save(PluginCall call) {
        String dataUrl = call.getString("dataUrl", "");
        String requestedName = call.getString("fileName", "JamdDmaj-Live-trade.png");
        if (dataUrl == null || !dataUrl.startsWith("data:image/png;base64,")) {
            call.reject("PNG data required");
            return;
        }
        String fileName = requestedName == null ? "JamdDmaj-Live-trade.png" : requestedName.replaceAll("[^A-Za-z0-9._-]", "-");
        if (!fileName.toLowerCase().endsWith(".png")) fileName = fileName + ".png";
        try {
            byte[] bytes = Base64.decode(dataUrl.substring("data:image/png;base64,".length()), Base64.DEFAULT);
            JSObject result = new JSObject();
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                ContentValues values = new ContentValues();
                values.put(MediaStore.MediaColumns.DISPLAY_NAME, fileName);
                values.put(MediaStore.MediaColumns.MIME_TYPE, "image/png");
                values.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/JamdDmaj");
                values.put(MediaStore.MediaColumns.IS_PENDING, 1);
                Uri uri = getContext().getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                if (uri == null) throw new IllegalStateException("Could not create download");
                try (OutputStream output = getContext().getContentResolver().openOutputStream(uri)) {
                    if (output == null) throw new IllegalStateException("Could not open download");
                    output.write(bytes);
                }
                values.clear();
                values.put(MediaStore.MediaColumns.IS_PENDING, 0);
                getContext().getContentResolver().update(uri, values, null, null);
                result.put("location", "Downloads/JamdDmaj/" + fileName);
                result.put("uri", uri.toString());
            } else {
                File dir = new File(getContext().getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS), "JamdDmaj");
                if (!dir.exists() && !dir.mkdirs()) throw new IllegalStateException("Could not create folder");
                File file = new File(dir, fileName);
                try (FileOutputStream output = new FileOutputStream(file)) {
                    output.write(bytes);
                }
                result.put("location", file.getAbsolutePath());
            }
            result.put("saved", true);
            call.resolve(result);
        } catch (Exception error) {
            call.reject("Could not save image: " + error.getMessage());
        }
    }
}
