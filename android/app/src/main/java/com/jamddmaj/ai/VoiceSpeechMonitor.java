package com.jamddmaj.ai;

import android.content.Context;
import android.media.AudioFormat;
import android.media.AudioRecord;
import android.media.MediaRecorder;
import android.media.audiofx.AcousticEchoCanceler;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.util.Log;
import java.util.Arrays;

/**
 * Detects the user's voice while Jamd's speech is playing.
 *
 * <p>It intentionally uses AudioRecord with acoustic echo cancellation instead of
 * Android's SpeechRecognizer. The speech recognizer takes exclusive audio focus
 * for every short session, which used to pause the assistant's neural audio and
 * made the microphone indicator blink repeatedly during playback.</p>
 */
final class VoiceSpeechMonitor {
    interface Listener {
        void onSpeechDetected(double rms, double baseline, double threshold);
    }

    private static final String TAG = "JamdVoiceMonitor";
    private static final int SAMPLE_RATE = 16000;
    private static final int FRAME_SAMPLES = 320; // 20 ms
    private static final int CALIBRATION_FRAMES = 15; // 300 ms
    private static final int CONFIRM_FRAMES = 8; // 160 ms
    private static final double MIN_THRESHOLD_RMS = 800.0;
    private static final double THRESHOLD_FACTOR = 2.2;
    private static final double MAX_SPEECH_ZCR = 0.42;
    private static final long MAX_RUN_MS = 300000L;

    private final Listener listener;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final Object lock = new Object();
    private volatile boolean running;
    private volatile boolean playbackStarted;
    private volatile AudioRecord activeRecord;
    private AcousticEchoCanceler echoCanceler;
    private Thread worker;

    VoiceSpeechMonitor(Listener listener) {
        this.listener = listener;
    }

    boolean isRunning() {
        return running;
    }

    boolean start(Context context) {
        synchronized (lock) {
            if (running) return true;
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
            activeRecord = record;
            playbackStarted = false;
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
                releaseResourcesLocked();
                return false;
            }
            if (record.getRecordingState() != AudioRecord.RECORDSTATE_RECORDING) {
                releaseResourcesLocked();
                return false;
            }
            running = true;
            worker = new Thread(this::run, "JamdVoiceMonitor");
            worker.start();
            Log.i(TAG, "started source=VOICE_COMMUNICATION echoCancellation=" + aec);
            return true;
        }
    }

    void markPlaybackStarted() {
        if (!running) return;
        synchronized (lock) {
            if (playbackStarted) return;
            playbackStarted = true;
            Log.d(TAG, "playback started");
        }
    }

    void stop() {
        AudioRecord record;
        synchronized (lock) {
            running = false;
            record = activeRecord;
        }
        try {
            if (record != null && record.getRecordingState() == AudioRecord.RECORDSTATE_RECORDING) {
                record.stop();
            }
        } catch (Exception ignored) {}
    }

    private void run() {
        AudioRecord record = activeRecord;
        if (record == null) {
            releaseResources();
            return;
        }
        short[] buffer = new short[FRAME_SAMPLES];
        double[] calibration = new double[CALIBRATION_FRAMES];
        int calibrationIndex = 0;
        int speechFrames = 0;
        int logFrames = 0;
        double zcrSum = 0.0;
        double baseline = 0.0;
        double threshold = Double.MAX_VALUE;
        long startedAt = SystemClock.elapsedRealtime();
        boolean detected = false;
        double detectedRms = 0.0;
        double detectedBaseline = 0.0;
        double detectedThreshold = 0.0;
        try {
            while (running) {
                if (SystemClock.elapsedRealtime() - startedAt > MAX_RUN_MS) {
                    Log.i(TAG, "monitor time limit reached");
                    break;
                }
                int read = record.read(buffer, 0, buffer.length, AudioRecord.READ_BLOCKING);
                if (read <= 0) {
                    if (!running) break;
                    try {
                        Thread.sleep(10);
                    } catch (InterruptedException interrupted) {
                        break;
                    }
                    continue;
                }
                if (!playbackStarted) continue;
                double rms = rms(buffer, read);
                double zcr = zeroCrossingRate(buffer, read);
                if (calibrationIndex < CALIBRATION_FRAMES) {
                    calibration[calibrationIndex++] = rms;
                    if (calibrationIndex == CALIBRATION_FRAMES) {
                        double[] ordered = Arrays.copyOf(calibration, calibration.length);
                        Arrays.sort(ordered);
                        baseline = ordered[(int) Math.floor((ordered.length - 1) * 0.8)];
                        threshold = Math.max(MIN_THRESHOLD_RMS, baseline * THRESHOLD_FACTOR);
                        Log.i(
                            TAG,
                            "calibrated baseline=" + Math.round(baseline)
                                + " threshold=" + Math.round(threshold)
                                + " min=" + Math.round(ordered[0])
                                + " max=" + Math.round(ordered[ordered.length - 1])
                        );
                    }
                    continue;
                }
                if (rms > threshold) {
                    speechFrames += 1;
                    zcrSum += zcr;
                } else {
                    speechFrames = 0;
                    zcrSum = 0.0;
                    baseline = baseline * 0.995 + rms * 0.005;
                    threshold = Math.max(MIN_THRESHOLD_RMS, baseline * THRESHOLD_FACTOR);
                }
                if (speechFrames >= CONFIRM_FRAMES) {
                    double meanZcr = zcrSum / (double) speechFrames;
                    if (meanZcr > MAX_SPEECH_ZCR) {
                        Log.d(
                            TAG,
                            "rejected broadband signal rms=" + Math.round(rms)
                                + " zcr=" + Math.round(meanZcr * 100.0) / 100.0
                        );
                        speechFrames = 0;
                        zcrSum = 0.0;
                        logFrames = 0;
                        continue;
                    }
                    detectedRms = rms;
                    detectedBaseline = baseline;
                    detectedThreshold = threshold;
                    detected = true;
                    Log.i(
                        TAG,
                            "speech detected rms=" + Math.round(detectedRms)
                                + " baseline=" + Math.round(detectedBaseline)
                                + " threshold=" + Math.round(detectedThreshold)
                                + " zcr=" + Math.round(meanZcr * 100.0) / 100.0
                        );
                    running = false;
                    break;
                }
                logFrames += 1;
                if (logFrames >= 25) {
                    logFrames = 0;
                    Log.d(
                        TAG,
                        "level rms=" + Math.round(rms)
                            + " baseline=" + Math.round(baseline)
                            + " threshold=" + Math.round(threshold)
                            + " zcr=" + Math.round(zcr * 100.0) / 100.0
                            + " speechFrames=" + speechFrames
                    );
                }
            }
        } catch (Exception error) {
            Log.w(TAG, "monitor ended: " + error.getClass().getSimpleName());
        } finally {
            releaseResources();
        }
        if (detected) {
            final double finalRms = detectedRms;
            final double finalBaseline = detectedBaseline;
            final double finalThreshold = detectedThreshold;
            mainHandler.post(() -> listener.onSpeechDetected(
                finalRms,
                finalBaseline,
                finalThreshold
            ));
        }
    }

    private static double rms(short[] buffer, int count) {
        long sum = 0;
        for (int index = 0; index < count; index += 1) {
            long sample = buffer[index];
            sum += sample * sample;
        }
        return Math.sqrt(sum / (double) Math.max(1, count));
    }

    private static double zeroCrossingRate(short[] buffer, int count) {
        if (count < 2) return 0.0;
        int previous = buffer[0];
        int crossings = 0;
        for (int index = 1; index < count; index += 1) {
            int current = buffer[index];
            if ((previous >= 0 && current < 0) || (previous < 0 && current >= 0)) {
                crossings += 1;
            }
            previous = current;
        }
        return crossings / (double) (count - 1);
    }

    private void releaseResources() {
        synchronized (lock) {
            running = false;
            if (echoCanceler != null) {
                try {
                    echoCanceler.setEnabled(false);
                    echoCanceler.release();
                } catch (Exception ignored) {}
                echoCanceler = null;
            }
            if (activeRecord != null) {
                try {
                    if (activeRecord.getRecordingState() == AudioRecord.RECORDSTATE_RECORDING) {
                        activeRecord.stop();
                    }
                } catch (Exception ignored) {}
                try {
                    activeRecord.release();
                } catch (Exception ignored) {}
                activeRecord = null;
            }
            worker = null;
        }
    }

    private void releaseResourcesLocked() {
        if (echoCanceler != null) {
            try {
                echoCanceler.setEnabled(false);
                echoCanceler.release();
            } catch (Exception ignored) {}
            echoCanceler = null;
        }
        if (activeRecord != null) {
            try {
                if (activeRecord.getRecordingState() == AudioRecord.RECORDSTATE_RECORDING) {
                    activeRecord.stop();
                }
            } catch (Exception ignored) {}
            try {
                activeRecord.release();
            } catch (Exception ignored) {}
            activeRecord = null;
        }
        running = false;
    }
}
