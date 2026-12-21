package com.jamddmaj.ai;

import android.content.Context;
import android.content.Intent;
import android.media.AudioFormat;
import android.media.AudioRecord;
import android.media.MediaRecorder;
import android.media.audiofx.AcousticEchoCanceler;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.ParcelFileDescriptor;
import android.os.SystemClock;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.util.Log;
import java.io.OutputStream;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.text.Normalizer;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Keeps one microphone capture alive while voice mode is listening and feeds the
 * PCM to the on-device speech recognizer through an audio source pipe.
 *
 * <p>Android's SpeechRecognizer normally opens and closes the microphone for
 * every short listening session. In a silent room that produces repeated
 * system beeps and a blinking microphone indicator. Feeding the recognizer our
 * own audio source and asking for a segmented session lets the microphone stay
 * owned by one AudioRecord while recognition continues without visible cycles.
 * The plugin resolves a single call once a final transcript arrives; no-speech
 * session timeouts are reconnected silently in the background.</p>
 */
final class ContinuousVoiceInput {
    interface Listener {
        void onTranscript(String text);
        void onError(String message);
    }

    private static final String TAG = "JamdVoiceEngine";
    private static final int SAMPLE_RATE = 16000;
    private static final int FRAME_SAMPLES = 320; // 20 ms
    private static final int MAX_QUEUE_FRAMES = 25; // 500 ms of pre-roll at most
    private static final long START_WATCHDOG_MS = 7000L;
    private static final long FINALIZE_QUIET_MS = 1000L;
    private static final long END_OF_SPEECH_FINALIZE_MS = 450L;
    private static final long WAKE_FOLLOWUP_MS = 8000L;
    private static final Pattern WORD_PATTERN = Pattern.compile("[\\p{L}\\p{N}']+");

    private final Context context;
    private final Listener listener;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final Object queueLock = new Object();
    private final ArrayDeque<byte[]> frames = new ArrayDeque<>();

    private volatile boolean active;
    private AudioRecord audioRecord;
    private AcousticEchoCanceler echoCanceler;
    private Thread captureThread;
    private SpeechRecognizer recognizer;
    private String language = "en-US";
    private volatile Session currentSession;
    private int sessionSequence;
    private boolean delivered;
    private boolean restartScheduled;
    private Runnable pendingRestart;
    private int consecutiveFailures;
    private final StringBuilder committedText = new StringBuilder();
    private String tentativeText = "";
    private Runnable finalizeRunnable;
    private boolean wakeRequired;
    private String[][] wakePhraseTokens = new String[0][];
    private long freeListenUntil;
    private boolean utteranceFollowUp;
    private boolean endOfSpeechSeen;

    ContinuousVoiceInput(Context context, Listener listener) {
        this.context = context.getApplicationContext();
        this.listener = listener;
    }

    static boolean isSupported(Context context) {
        if (Build.VERSION.SDK_INT < 33) return false;
        try {
            return SpeechRecognizer.isOnDeviceRecognitionAvailable(context);
        } catch (Exception error) {
            Log.w(TAG, "on-device availability check failed: " + error.getClass().getSimpleName());
            return false;
        }
    }

    boolean start(String requestedLanguage, String[] wakePhrases, boolean requireWake, long followUpMs) {
        final boolean[] started = new boolean[1];
        runOnMainSync(() -> started[0] = startOnMain(requestedLanguage, wakePhrases, requireWake, followUpMs));
        return started[0];
    }

    private boolean startOnMain(String requestedLanguage, String[] wakePhrases, boolean requireWake, long followUpMs) {
        if (active) return true;
        if (!isSupported(context)) return false;
            language = requestedLanguage == null || requestedLanguage.trim().isEmpty()
                ? "en-US"
                : requestedLanguage.trim();
            wakePhraseTokens = requireWake ? normalizeWakePhrases(wakePhrases) : new String[0][];
            wakeRequired = requireWake && wakePhraseTokens.length > 0;
            freeListenUntil = wakeRequired && followUpMs > 0
                ? SystemClock.elapsedRealtime() + Math.min(followUpMs, 15000L)
                : 0L;
            utteranceFollowUp = false;

            int minimum = AudioRecord.getMinBufferSize(
                SAMPLE_RATE,
                AudioFormat.CHANNEL_IN_MONO,
                AudioFormat.ENCODING_PCM_16BIT
            );
            if (minimum <= 0) minimum = FRAME_SAMPLES * 2 * 8;
            int bufferSize = Math.max(minimum * 2, FRAME_SAMPLES * 2 * 20);
            AudioRecord record;
            try {
                record = new AudioRecord(
                    MediaRecorder.AudioSource.VOICE_COMMUNICATION,
                    SAMPLE_RATE,
                    AudioFormat.CHANNEL_IN_MONO,
                    AudioFormat.ENCODING_PCM_16BIT,
                    bufferSize
                );
            } catch (Exception error) {
                Log.w(TAG, "AudioRecord creation failed: " + error.getClass().getSimpleName());
                return false;
            }
            if (record.getState() != AudioRecord.STATE_INITIALIZED) {
                record.release();
                return false;
            }

            boolean aec = false;
            try {
                if (AcousticEchoCanceler.isAvailable()) {
                    echoCanceler = AcousticEchoCanceler.create(record.getAudioSessionId());
                    if (echoCanceler != null) {
                        echoCanceler.setEnabled(true);
                        aec = echoCanceler.getEnabled();
                    }
                }
            } catch (Exception error) {
                Log.w(TAG, "Echo cancellation unavailable: " + error.getClass().getSimpleName());
            }

            try {
                record.startRecording();
            } catch (Exception error) {
                Log.w(TAG, "AudioRecord start failed: " + error.getClass().getSimpleName());
                releaseAudioLocked(record);
                return false;
            }
            if (record.getRecordingState() != AudioRecord.RECORDSTATE_RECORDING) {
                releaseAudioLocked(record);
                return false;
            }

            audioRecord = record;
            delivered = false;
            consecutiveFailures = 0;
            sessionSequence = 0;
            resetTranscriptState();
            synchronized (queueLock) {
                frames.clear();
            }
            active = true;
            Thread capture = new Thread(this::captureLoop, "JamdVoiceCapture");
            captureThread = capture;
            capture.start();
            Log.i(TAG, "started sampleRate=" + SAMPLE_RATE + " echoCancellation=" + aec
                + " wakeRequired=" + wakeRequired + " wakePhrases=" + wakePhraseTokens.length
                + " followUpMs=" + Math.max(0L, Math.min(followUpMs, 15000L)));
            startRecognitionSession();
            return true;
    }

    void stop() {
        runOnMainSync(this::stopOnMain);
    }

    private void stopOnMain() {
        if (!active && audioRecord == null && recognizer == null) return;
            active = false;
            delivered = true;
            cancelRestart();
            resetTranscriptState();
            closeCurrentSession(true);
            AudioRecord record = audioRecord;
            if (record != null) {
                try {
                    if (record.getRecordingState() == AudioRecord.RECORDSTATE_RECORDING) {
                        record.stop();
                    }
                } catch (Exception ignored) {}
            }
            synchronized (queueLock) {
                queueLock.notifyAll();
            }
            Thread capture = captureThread;
            if (capture != null && capture != Thread.currentThread()) {
                try {
                    capture.join(350);
                } catch (InterruptedException ignored) {}
            }
            releaseRecognizer();
            if (echoCanceler != null) {
                try {
                    echoCanceler.setEnabled(false);
                    echoCanceler.release();
                } catch (Exception ignored) {}
                echoCanceler = null;
            }
            if (record != null) {
                try {
                    record.release();
                } catch (Exception ignored) {}
            }
            audioRecord = null;
            captureThread = null;
            synchronized (queueLock) {
                frames.clear();
            }
            Log.i(TAG, "stopped");
    }

    void destroy() {
        stop();
    }

    private void runOnMainSync(Runnable action) {
        if (Looper.myLooper() == Looper.getMainLooper()) {
            action.run();
            return;
        }
        CountDownLatch latch = new CountDownLatch(1);
        mainHandler.post(() -> {
            try {
                action.run();
            } catch (Throwable error) {
                Log.w(TAG, "main-thread action failed: " + error.getClass().getSimpleName());
            } finally {
                latch.countDown();
            }
        });
        try {
            if (!latch.await(2500, TimeUnit.MILLISECONDS)) {
                Log.w(TAG, "main-thread action timed out");
            }
        } catch (InterruptedException interrupted) {
            Thread.currentThread().interrupt();
        }
    }

    private void releaseAudioLocked(AudioRecord record) {
        if (echoCanceler != null) {
            try {
                echoCanceler.setEnabled(false);
                echoCanceler.release();
            } catch (Exception ignored) {}
            echoCanceler = null;
        }
        if (record != null) {
            try {
                record.release();
            } catch (Exception ignored) {}
        }
    }

    private void captureLoop() {
        AudioRecord record = audioRecord;
        if (record == null) return;
        short[] samples = new short[FRAME_SAMPLES];
        while (active) {
            int read;
            try {
                read = record.read(samples, 0, FRAME_SAMPLES, AudioRecord.READ_BLOCKING);
            } catch (Exception error) {
                if (active) Log.w(TAG, "capture read failed: " + error.getClass().getSimpleName());
                break;
            }
            if (read <= 0) {
                if (!active) break;
                try {
                    Thread.sleep(5);
                } catch (InterruptedException interrupted) {
                    break;
                }
                continue;
            }
            byte[] pcm = new byte[read * 2];
            ByteBuffer.wrap(pcm).order(ByteOrder.LITTLE_ENDIAN).asShortBuffer().put(samples, 0, read);
            synchronized (queueLock) {
                frames.addLast(pcm);
                while (frames.size() > MAX_QUEUE_FRAMES) frames.removeFirst();
                queueLock.notifyAll();
            }
        }
    }

    private void startRecognitionSession() {
        if (!active || delivered) return;
        cancelRestart();
        closeCurrentSession(true);
        resetTranscriptState();
        Session session = null;
        try {
            if (recognizer == null) {
                recognizer = SpeechRecognizer.createOnDeviceSpeechRecognizer(context);
                if (recognizer == null) throw new IllegalStateException("no on-device recognizer");
            }
            final int sessionId = ++sessionSequence;
            session = new Session(sessionId);
            ParcelFileDescriptor[] pipe = ParcelFileDescriptor.createPipe();
            session.readEnd = pipe[0];
            session.writeEnd = pipe[1];
            session.output = new ParcelFileDescriptor.AutoCloseOutputStream(session.writeEnd);
            currentSession = session;
            recognizer.setRecognitionListener(new SessionListener(sessionId));
            recognizer.startListening(buildIntent(session.readEnd));
            final Session writerSession = session;
            Thread writer = new Thread(() -> writerLoop(writerSession), "JamdVoiceWriter");
            session.writer = writer;
            writer.start();
            Session watchdogSession = session;
            session.watchdog = () -> {
                if (active && !delivered && currentSession == watchdogSession && !watchdogSession.signaled) {
                    Log.w(TAG, "session startup watchdog fired");
                    handleSessionFailure(watchdogSession.id, "startup-timeout");
                }
            };
            mainHandler.postDelayed(session.watchdog, START_WATCHDOG_MS);
            Log.i(TAG, "session=" + sessionId + " started language=" + language);
        } catch (Exception error) {
            Log.w(TAG, "session start failed: " + error.getClass().getSimpleName());
            if (session != null) {
                currentSession = session;
                closeCurrentSession(true);
            } else if (recognizer != null) {
                releaseRecognizer();
            }
            handleSessionFailure(0, "start-failed");
        }
    }

    private Intent buildIntent(ParcelFileDescriptor audioSource) {
        Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, language);
        intent.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1);
        intent.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true);
        intent.putExtra(RecognizerIntent.EXTRA_ENABLE_FORMATTING, RecognizerIntent.FORMATTING_OPTIMIZE_QUALITY);
        intent.putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, context.getPackageName());
        intent.putExtra(RecognizerIntent.EXTRA_AUDIO_SOURCE, audioSource);
        intent.putExtra(RecognizerIntent.EXTRA_AUDIO_SOURCE_CHANNEL_COUNT, 1);
        intent.putExtra(RecognizerIntent.EXTRA_AUDIO_SOURCE_ENCODING, AudioFormat.ENCODING_PCM_16BIT);
        intent.putExtra(RecognizerIntent.EXTRA_AUDIO_SOURCE_SAMPLING_RATE, SAMPLE_RATE);
        intent.putExtra(RecognizerIntent.EXTRA_SEGMENTED_SESSION, RecognizerIntent.EXTRA_AUDIO_SOURCE);
        return intent;
    }

    private void writerLoop(Session session) {
        while (active && session.running && currentSession == session) {
            byte[] frame;
            synchronized (queueLock) {
                while (frames.isEmpty() && active && session.running) {
                    try {
                        queueLock.wait(200);
                    } catch (InterruptedException interrupted) {
                        return;
                    }
                }
                if (!active || !session.running || currentSession != session || frames.isEmpty()) return;
                frame = frames.removeFirst();
            }
            try {
                OutputStream output = session.output;
                if (output == null) return;
                output.write(frame);
            } catch (Exception error) {
                if (active) {
                    Log.w(TAG, "writer failed: " + error.getClass().getSimpleName());
                    mainHandler.post(() -> handleSessionFailure(session.id, "writer-failed"));
                }
                return;
            }
        }
    }

    private void closeCurrentSession(boolean cancelRecognition) {
        Session session = currentSession;
        currentSession = null;
        if (session == null) return;
        session.running = false;
        if (session.watchdog != null) {
            mainHandler.removeCallbacks(session.watchdog);
            session.watchdog = null;
        }
        if (cancelRecognition && recognizer != null) {
            try {
                recognizer.cancel();
            } catch (Exception ignored) {}
        }
        try {
            if (session.output != null) session.output.close();
        } catch (Exception ignored) {}
        try {
            if (session.readEnd != null) session.readEnd.close();
        } catch (Exception ignored) {}
        try {
            if (session.writeEnd != null) session.writeEnd.close();
        } catch (Exception ignored) {}
        synchronized (queueLock) {
            queueLock.notifyAll();
        }
        Thread writer = session.writer;
        if (writer != null && writer != Thread.currentThread()) {
            try {
                writer.join(120);
            } catch (InterruptedException ignored) {}
        }
    }

    private void releaseRecognizer() {
        SpeechRecognizer current = recognizer;
        recognizer = null;
        if (current == null) return;
        try {
            current.cancel();
        } catch (Exception ignored) {}
        try {
            current.destroy();
        } catch (Exception ignored) {}
    }

    private void scheduleRestart(long delayMs, boolean recreateRecognizer) {
        if (!active || delivered || restartScheduled) return;
        restartScheduled = true;
        pendingRestart = () -> {
            pendingRestart = null;
            restartScheduled = false;
            if (!active || delivered) return;
            if (recreateRecognizer) releaseRecognizer();
            startRecognitionSession();
        };
        mainHandler.postDelayed(pendingRestart, delayMs);
    }

    private void cancelRestart() {
        if (pendingRestart != null) {
            mainHandler.removeCallbacks(pendingRestart);
            pendingRestart = null;
        }
        restartScheduled = false;
    }

    private void handleSessionFailure(int sessionId, String reason) {
        Session session = currentSession;
        if (sessionId != 0 && (session == null || session.id != sessionId)) return;
        if (!active || delivered) return;
        if (session == null) {
            consecutiveFailures += 1;
            if (consecutiveFailures >= 5) {
                delivered = true;
                Log.w(TAG, "continuous input failed repeatedly during startup");
                listener.onError("audio-capture");
                return;
            }
            scheduleRestart(Math.min(2500L, 300L * consecutiveFailures), true);
            return;
        }
        Log.i(TAG, "session=" + sessionId + " failed reason=" + reason);
        closeCurrentSession(true);
        resetTranscriptState();
        consecutiveFailures += 1;
        if (consecutiveFailures >= 5) {
            delivered = true;
            listener.onError("audio-capture");
            return;
        }
        scheduleRestart(Math.min(2500L, 500L * consecutiveFailures), true);
    }

    private void handleRecognitionError(int sessionId, int errorCode) {
        Session session = currentSession;
        if (session == null || session.id != sessionId || !active || delivered) return;
        Log.i(TAG, "session=" + sessionId + " error=" + errorCode);
        boolean quiet = errorCode == SpeechRecognizer.ERROR_NO_MATCH
            || errorCode == SpeechRecognizer.ERROR_SPEECH_TIMEOUT;
        closeCurrentSession(false);
        resetTranscriptState();
        if (quiet) {
            consecutiveFailures = 0;
            scheduleRestart(180L, false);
            return;
        }
        consecutiveFailures += 1;
        if (consecutiveFailures >= 5) {
            delivered = true;
            Log.w(TAG, "recognition failed repeatedly code=" + errorCode);
            listener.onError("audio-capture");
            return;
        }
        scheduleRestart(Math.min(2500L, 600L * consecutiveFailures), true);
    }

    private void handleEndOfSession(int sessionId) {
        Session session = currentSession;
        if (session == null || session.id != sessionId || !active || delivered) return;
        if (hasTranscriptText()) {
            if (finalizeText(sessionId, combinedTranscript())) return;
            if (!active || delivered) return;
            Session current = currentSession;
            if (current == null || current.id != sessionId) return;
            closeCurrentSession(false);
            resetTranscriptState();
            scheduleRestart(160L, false);
            return;
        }
        Log.i(TAG, "session=" + sessionId + " ended without a final result");
        closeCurrentSession(false);
        resetTranscriptState();
        scheduleRestart(160L, false);
    }

    private boolean finalizeText(int sessionId, String text) {
        Session session = currentSession;
        if (session == null || session.id != sessionId || !active || delivered) return false;
        String transcript = text == null ? "" : text.trim();
        if (transcript.isEmpty()) return false;
        if (!wakeRequired) {
            finishTranscript(sessionId, transcript);
            return true;
        }
        long now = SystemClock.elapsedRealtime();
        boolean followUp = utteranceFollowUp || now <= freeListenUntil;
        WakeMatch match = extractWakeCommand(transcript, false);
        if (followUp) {
            utteranceFollowUp = false;
            if (match.matched) {
                if (match.command.isEmpty()) {
                    freeListenUntil = now + WAKE_FOLLOWUP_MS;
                    Log.i(TAG, "session=" + sessionId + " wake only during follow-up");
                    resetTranscriptState();
                    return false;
                }
                finishTranscript(sessionId, match.command);
                return true;
            }
            finishTranscript(sessionId, transcript);
            return true;
        }
        if (!match.matched) {
            Log.i(TAG, "session=" + sessionId + " ignored external speech characters=" + transcript.length());
            resetTranscriptState();
            return false;
        }
        if (match.command.isEmpty()) {
            freeListenUntil = now + WAKE_FOLLOWUP_MS;
            Log.i(TAG, "session=" + sessionId + " wake detected, waiting for command");
            resetTranscriptState();
            return false;
        }
        Log.i(TAG, "session=" + sessionId + " wake command characters=" + match.command.length());
        finishTranscript(sessionId, match.command);
        return true;
    }

    private void finishTranscript(int sessionId, String text) {
        Session session = currentSession;
        if (session == null || session.id != sessionId || !active || delivered) return;
        String transcript = text == null ? "" : text.trim();
        if (transcript.isEmpty()) return;
        delivered = true;
        cancelFinalize();
        cancelRestart();
        closeCurrentSession(true);
        resetTranscriptState();
        Log.i(TAG, "final transcript characters=" + transcript.length());
        listener.onTranscript(transcript);
    }

    private void resetTranscriptState() {
        cancelFinalize();
        committedText.setLength(0);
        tentativeText = "";
        utteranceFollowUp = false;
        endOfSpeechSeen = false;
    }

    private void cancelFinalize() {
        if (finalizeRunnable != null) {
            mainHandler.removeCallbacks(finalizeRunnable);
            finalizeRunnable = null;
        }
    }

    private boolean hasTranscriptText() {
        return committedText.length() > 0 || !tentativeText.isEmpty();
    }

    private String combinedTranscript() {
        return (committedText.toString() + tentativeText).trim();
    }

    private void scheduleFinalize(int sessionId) {
        if (!active || delivered || !hasTranscriptText()) return;
        cancelFinalize();
        finalizeRunnable = () -> {
            finalizeRunnable = null;
            Session session = currentSession;
            if (!active || delivered || session == null || session.id != sessionId) return;
            String transcript = combinedTranscript();
            if (!transcript.isEmpty()) {
                Log.i(TAG, "session=" + sessionId + " quiet finalize characters=" + transcript.length());
                finalizeText(sessionId, transcript);
            }
        };
        mainHandler.postDelayed(finalizeRunnable, endOfSpeechSeen ? END_OF_SPEECH_FINALIZE_MS : FINALIZE_QUIET_MS);
    }

    private void markFollowUpIfOpen() {
        if (wakeRequired && !utteranceFollowUp && SystemClock.elapsedRealtime() <= freeListenUntil) {
            utteranceFollowUp = true;
        }
    }

    private WakeMatch extractWakeCommand(String transcript, boolean allowLeadingSpeech) {
        WakeMatch first = extractWakeCommandOnce(transcript, allowLeadingSpeech);
        if (!first.matched) return WakeMatch.NONE;
        String command = first.command;
        while (true) {
            WakeMatch repeated = extractWakeCommandOnce(command, false);
            if (!repeated.matched) break;
            command = repeated.command;
        }
        return new WakeMatch(true, command);
    }

    private WakeMatch extractWakeCommandOnce(String transcript, boolean allowLeadingSpeech) {
        if (transcript == null || transcript.isEmpty() || wakePhraseTokens.length == 0) {
            return WakeMatch.NONE;
        }
        ArrayList<int[]> spans = new ArrayList<>();
        ArrayList<String> tokens = transcriptTokens(transcript, spans);
        if (tokens.isEmpty()) return WakeMatch.NONE;
        for (String[] phrase : wakePhraseTokens) {
            if (tokens.size() < phrase.length) continue;
            int lastStart = allowLeadingSpeech ? tokens.size() - phrase.length : 0;
            for (int start = 0; start <= lastStart; start += 1) {
                boolean matches = true;
                for (int index = 0; index < phrase.length; index += 1) {
                    if (!phrase[index].equals(tokens.get(start + index))) {
                        matches = false;
                        break;
                    }
                }
                if (!matches) continue;
                int end = spans.get(start + phrase.length - 1)[1];
                String remainder = transcript.substring(Math.min(end, transcript.length()));
                remainder = remainder.replaceFirst("^[\\s,.;:!?¿¡\\-–—]+", "").trim();
                return new WakeMatch(true, remainder);
            }
        }
        return WakeMatch.NONE;
    }

    private static ArrayList<String> transcriptTokens(String text, ArrayList<int[]> spans) {
        ArrayList<String> tokens = new ArrayList<>();
        if (text == null || text.isEmpty()) return tokens;
        Matcher matcher = WORD_PATTERN.matcher(text);
        while (matcher.find()) {
            tokens.add(normalizeWord(matcher.group()));
            if (spans != null) spans.add(new int[]{matcher.start(), matcher.end()});
        }
        return tokens;
    }

    private static String normalizeWord(String word) {
        String decomposed = Normalizer.normalize(word, Normalizer.Form.NFD);
        StringBuilder result = new StringBuilder(decomposed.length());
        for (int index = 0; index < decomposed.length(); index += 1) {
            char character = decomposed.charAt(index);
            int type = Character.getType(character);
            if (type == Character.NON_SPACING_MARK || type == Character.COMBINING_SPACING_MARK) continue;
            result.append(Character.toLowerCase(character));
        }
        return result.toString();
    }

    private static String[][] normalizeWakePhrases(String[] phrases) {
        if (phrases == null || phrases.length == 0) return new String[0][];
        ArrayList<String[]> deduplicated = new ArrayList<>();
        for (String phrase : phrases) {
            ArrayList<String> tokens = transcriptTokens(phrase, null);
            if (tokens.isEmpty()) continue;
            boolean duplicate = false;
            for (String[] existing : deduplicated) {
                if (existing.length != tokens.size()) continue;
                boolean same = true;
                for (int index = 0; index < existing.length; index += 1) {
                    if (!existing[index].equals(tokens.get(index))) {
                        same = false;
                        break;
                    }
                }
                if (same) {
                    duplicate = true;
                    break;
                }
            }
            if (!duplicate) deduplicated.add(tokens.toArray(new String[0]));
        }
        for (int index = 1; index < deduplicated.size(); index += 1) {
            String[] current = deduplicated.get(index);
            int position = index - 1;
            while (position >= 0 && deduplicated.get(position).length < current.length) {
                deduplicated.set(position + 1, deduplicated.get(position));
                position -= 1;
            }
            deduplicated.set(position + 1, current);
        }
        return deduplicated.toArray(new String[0][]);
    }

    private static String appendTail(CharSequence text, String segment) {
        String next = segment == null ? "" : segment.trim();
        if (next.isEmpty()) return "";
        if (text == null || text.length() == 0) return next;
        int previous = Character.codePointBefore(text, text.length());
        int first = next.codePointAt(0);
        boolean spaced = !isUnspacedScript(previous) && !isUnspacedScript(first);
        return spaced ? " " + next : next;
    }

    private static boolean isUnspacedScript(int codePoint) {
        Character.UnicodeScript script = Character.UnicodeScript.of(codePoint);
        return script == Character.UnicodeScript.HAN
            || script == Character.UnicodeScript.HIRAGANA
            || script == Character.UnicodeScript.KATAKANA
            || script == Character.UnicodeScript.THAI;
    }

    private static String firstResult(Bundle bundle) {
        if (bundle == null) return "";
        ArrayList<String> matches = bundle.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
        if (matches == null) return "";
        StringBuilder combined = new StringBuilder();
        for (String match : matches) {
            if (match == null) continue;
            String cleaned = match.trim();
            if (cleaned.isEmpty()) continue;
            if (combined.length() > 0) combined.append(' ');
            combined.append(cleaned);
        }
        return combined.toString();
    }

    private static final class WakeMatch {
        static final WakeMatch NONE = new WakeMatch(false, "");
        final boolean matched;
        final String command;

        WakeMatch(boolean matched, String command) {
            this.matched = matched;
            this.command = command == null ? "" : command;
        }
    }

    private static final class Session {
        final int id;
        OutputStream output;
        ParcelFileDescriptor readEnd;
        ParcelFileDescriptor writeEnd;
        Thread writer;
        volatile boolean running = true;
        volatile boolean signaled;
        Runnable watchdog;

        Session(int id) {
            this.id = id;
        }
    }

    private final class SessionListener implements RecognitionListener {
        private final int sessionId;

        SessionListener(int sessionId) {
            this.sessionId = sessionId;
        }

        private Session markSignaled() {
            Session session = currentSession;
            if (session == null || session.id != sessionId) return null;
            session.signaled = true;
            return session;
        }

        @Override
        public void onReadyForSpeech(Bundle params) {
            if (markSignaled() == null) return;
            consecutiveFailures = 0;
            Log.i(TAG, "session=" + sessionId + " ready");
        }

        @Override
        public void onBeginningOfSpeech() {
            if (markSignaled() == null) return;
            markFollowUpIfOpen();
            endOfSpeechSeen = false;
            cancelFinalize();
            Log.i(TAG, "session=" + sessionId + " speech started");
        }

        @Override
        public void onRmsChanged(float rmsdB) {}

        @Override
        public void onBufferReceived(byte[] buffer) {}

        @Override
        public void onEndOfSpeech() {
            if (markSignaled() == null) return;
            endOfSpeechSeen = true;
            Log.i(TAG, "session=" + sessionId + " speech ended");
            scheduleFinalize(sessionId);
        }

        @Override
        public void onError(int error) {
            if (markSignaled() == null) return;
            handleRecognitionError(sessionId, error);
        }

        @Override
        public void onResults(Bundle results) {
            if (markSignaled() == null) return;
            String text = firstResult(results);
            Log.i(TAG, "session=" + sessionId + " results characters=" + text.length());
            if (!text.isEmpty()) {
                if (!finalizeText(sessionId, text)) {
                    Session current = currentSession;
                    if (active && !delivered && current != null && current.id == sessionId) {
                        closeCurrentSession(false);
                        resetTranscriptState();
                        scheduleRestart(160L, false);
                    }
                }
            } else {
                handleEndOfSession(sessionId);
            }
        }

        @Override
        public void onPartialResults(Bundle partialResults) {
            if (markSignaled() == null) return;
            markFollowUpIfOpen();
            String text = firstResult(partialResults);
            if (text.isEmpty()) return;
            Log.i(TAG, "session=" + sessionId + " partial characters=" + text.length());
            tentativeText = appendTail(committedText, text);
            scheduleFinalize(sessionId);
        }

        @Override
        public void onEvent(int eventType, Bundle params) {}

        @Override
        public void onSegmentResults(Bundle segmentResults) {
            if (markSignaled() == null) return;
            markFollowUpIfOpen();
            String text = firstResult(segmentResults);
            Log.i(TAG, "session=" + sessionId + " segment characters=" + text.length());
            if (text.isEmpty()) return;
            committedText.append(appendTail(committedText, text));
            tentativeText = "";
            scheduleFinalize(sessionId);
        }

        @Override
        public void onEndOfSegmentedSession() {
            if (markSignaled() == null) return;
            handleEndOfSession(sessionId);
        }
    }
}
