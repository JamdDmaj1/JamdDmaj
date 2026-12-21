import { access, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const pluginRoot = resolve(
  import.meta.dirname,
  "..",
  "node_modules",
  "@capacitor-community",
  "speech-recognition"
);
const androidSourcePath = resolve(
  pluginRoot,
  "android",
  "src",
  "main",
  "java",
  "com",
  "getcapacitor",
  "community",
  "speechrecognition",
  "SpeechRecognition.java"
);
const swiftPath = resolve(pluginRoot, "ios", "Plugin", "Plugin.swift");

function replaceExactly(source, search, replacement, expectedCount = 1) {
  const count = source.split(search).length - 1;
  if (count !== expectedCount) {
    throw new Error(
      `Expected ${expectedCount} occurrence(s) of ${JSON.stringify(search.slice(0, 100))}, found ${count}.`
    );
  }
  return source.split(search).join(replacement);
}

async function prepareAndroidSpeechRecognition() {
  let java;
  try {
    java = await readFile(androidSourcePath, "utf8");
  } catch {
    console.log("Speech recognition Android plugin is not installed; skipping Android preparation.");
    return;
  }
  if (java.includes("JAMD_ANDROID_SPEECH_ON_DEVICE")) {
    console.log("Android speech recognition on-device patch already applied.");
  } else {
    java = replaceExactly(
      java,
      `    private final ReentrantLock lock = new ReentrantLock();
    private boolean listening = false;`,
      `    private final ReentrantLock lock = new ReentrantLock();
    private boolean listening = false;
    // JAMD_ANDROID_SPEECH_ON_DEVICE
    private boolean useOnDeviceRecognition = true;
    private boolean usingOnDeviceRecognition = false;`
    );
    java = replaceExactly(
      java,
      "SpeechRecognizer.createSpeechRecognizer(bridge.getActivity())",
      "createRecognizer()",
      2
    );
    java = replaceExactly(
      java,
      "    private void beginListening(",
      `    // JAMD_ANDROID_SPEECH_ON_DEVICE
    private SpeechRecognizer createRecognizer() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S
            && useOnDeviceRecognition
            && SpeechRecognizer.isOnDeviceRecognitionAvailable(bridge.getContext())) {
            try {
                android.util.Log.i(TAG, "Using on-device speech recognizer");
                usingOnDeviceRecognition = true;
                return SpeechRecognizer.createOnDeviceSpeechRecognizer(bridge.getContext());
            } catch (Exception error) {
                useOnDeviceRecognition = false;
                usingOnDeviceRecognition = false;
                android.util.Log.i(TAG, "On-device recognizer failed; using system: " + error.getMessage());
            }
        }
        android.util.Log.i(TAG, "Using system speech recognizer");
        usingOnDeviceRecognition = false;
        return SpeechRecognizer.createSpeechRecognizer(bridge.getActivity());
    }

    private void beginListening(`
    );
    java = replaceExactly(
      java,
      `        boolean popup = call.getBoolean("popup", false);
        beginListening(language, maxResults, prompt, partialResults, popup, call);`,
      `        boolean popup = call.getBoolean("popup", false);
        String debugSource = call.getString("debugSource", "unknown");
        int debugRun = call.getInt("debugRun", -1);
        android.util.Log.i("JamdSpeech", "start source=" + debugSource + " run=" + debugRun + " lang=" + language
            + " partial=" + partialResults + " popup=" + popup);
        beginListening(language, maxResults, prompt, partialResults, popup, call);`
    );
    java = replaceExactly(
      java,
      `    public void stop(final PluginCall call) {
        try {
            stopListening();`,
      `    public void stop(final PluginCall call) {
        try {
            android.util.Log.i("JamdSpeech", "stop requested");
            stopListening();`
    );
    java = replaceExactly(
      java,
      `                        speechRecognizer.setRecognitionListener(listener);
                        speechRecognizer.startListening(intent);
                        SpeechRecognition.this.listening(true);`,
      `                        speechRecognizer.setRecognitionListener(listener);
                        speechRecognizer.startListening(intent);
                        android.util.Log.i("JamdSpeech", "startListening dispatched partial=" + partialResults
                            + " popup=" + showPopup);
                        SpeechRecognition.this.listening(true);`
    );
    java = replaceExactly(
      java,
      `        @Override
        public void onReadyForSpeech(Bundle params) {}`,
      `        @Override
        public void onReadyForSpeech(Bundle params) {
            android.util.Log.i("JamdSpeech", "onReadyForSpeech");
        }`
    );
    java = replaceExactly(
      java,
      `        @Override
        public void onBeginningOfSpeech() {
            try {`,
      `        @Override
        public void onBeginningOfSpeech() {
            android.util.Log.i("JamdSpeech", "onBeginningOfSpeech");
            try {`
    );
    java = replaceExactly(
      java,
      `        @Override
        public void onEndOfSpeech() {
            bridge`,
      `        @Override
        public void onEndOfSpeech() {
            android.util.Log.i("JamdSpeech", "onEndOfSpeech");
            bridge`
    );
    java = replaceExactly(
      java,
      `        @Override
        public void onError(int error) {
            SpeechRecognition.this.stopListening();
            String errorMssg = getErrorText(error);

            if (this.call != null) {
                call.reject(errorMssg);
            }
        }`,
      `        @Override
        public void onError(int error) {
            SpeechRecognition.this.stopListening();
            String errorMssg = getErrorText(error);
            android.util.Log.i("JamdSpeech", "onError code=" + error + " message=" + errorMssg
                + " onDevice=" + usingOnDeviceRecognition);
            if (usingOnDeviceRecognition && (error == 11 || error == 12 || error == 13 || error == 14 || error == 15)) {
                useOnDeviceRecognition = false;
                android.util.Log.i("JamdSpeech", "Disabling on-device recognition after error " + error);
            }

            if (this.call != null) {
                call.reject(errorMssg);
            }
        }`
    );
    java = replaceExactly(
      java,
      `        @Override
        public void onResults(Bundle results) {
            ArrayList<String> matches = results.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);`,
      `        @Override
        public void onResults(Bundle results) {
            ArrayList<String> matches = results.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
            android.util.Log.i("JamdSpeech", "onResults matches=" + (matches == null ? 0 : matches.size()));`
    );
    await writeFile(androidSourcePath, java, "utf8");
    console.log("Prepared Android speech recognition for on-device recognition and diagnostics.");
  }
}

await prepareAndroidSpeechRecognition();

try {
  await access(swiftPath);
} catch {
  console.log("Speech recognition plugin is not installed; skipping iOS preparation.");
  process.exit(0);
}

let swift = await readFile(swiftPath, "utf8");
const originalDeclaration = "public class SpeechRecognition: CAPPlugin {";

if (swift.includes(originalDeclaration)) {
  swift = swift.replace(
    originalDeclaration,
    `public class SpeechRecognition: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "SpeechRecognitionPlugin"
    public let jsName = "SpeechRecognition"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "available", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "start", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stop", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "getSupportedLanguages", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "isListening", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "checkPermissions", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "requestPermissions", returnType: CAPPluginReturnPromise)
    ]`
  );
  await writeFile(swiftPath, swift);
}

const packageSwift = `// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "CapacitorCommunitySpeechRecognition",
    platforms: [.iOS(.v15)],
    products: [
        .library(
            name: "CapacitorCommunitySpeechRecognition",
            targets: ["CapacitorCommunitySpeechRecognition"])
    ],
    dependencies: [
        .package(
            url: "https://github.com/ionic-team/capacitor-swift-pm.git",
            from: "8.0.0")
    ],
    targets: [
        .target(
            name: "CapacitorCommunitySpeechRecognition",
            dependencies: [
                .product(name: "Capacitor", package: "capacitor-swift-pm"),
                .product(name: "Cordova", package: "capacitor-swift-pm")
            ],
            path: "ios/Plugin",
            exclude: ["Info.plist", "Plugin.h", "Plugin.m"])
    ]
)
`;

await writeFile(resolve(pluginRoot, "Package.swift"), packageSwift);
console.log("Prepared speech recognition for iOS Swift Package Manager.");
