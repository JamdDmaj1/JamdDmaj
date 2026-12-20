package com.jamddmaj.ai;

import android.content.Intent;
import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(LearnNotificationsPlugin.class);
        registerPlugin(ExternalWalletPlugin.class);
        registerPlugin(DevnetWalletPlugin.class);
        registerPlugin(NativeWalletPlugin.class);
        registerPlugin(AccountSessionPlugin.class);
        registerPlugin(MarketPushPlugin.class);
        registerPlugin(UpdateInstallerPlugin.class);
        registerPlugin(SaveImagePlugin.class);
        registerPlugin(VoiceBackgroundPlugin.class);
        super.onCreate(savedInstanceState);
    }

    @Override
    public void onDestroy() {
        if (isFinishing()) {
            stopService(new Intent(this, VoiceBackgroundService.class));
        }
        super.onDestroy();
    }
}
