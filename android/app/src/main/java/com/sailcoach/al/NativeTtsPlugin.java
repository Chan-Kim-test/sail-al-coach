package com.sailcoach.al;

import android.content.Context;
import android.media.AudioAttributes;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.speech.tts.Voice;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Set;

@CapacitorPlugin(name = "NativeTts")
public class NativeTtsPlugin extends Plugin {
    private static final String GOOGLE_TTS_ENGINE = "com.google.android.tts";
    private static final long INIT_TIMEOUT_MS = 4500L;
    private static final int MAX_CHUNK_CHARS = 3000;

    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final List<Runnable> pendingActions = new ArrayList<>();

    private TextToSpeech tts;
    private boolean isInitializing = false;
    private boolean isReady = false;
    private boolean triedGoogleFallback = false;
    private int initGeneration = 0;
    private int langStatus = TextToSpeech.LANG_NOT_SUPPORTED;
    private String activeVoiceName = null;
    private String activeEngine = null;
    private int voiceCount = 0;
    private int englishCount = 0;

    @Override
    public void load() {
        super.load();
        ensureInitialized(null);
    }

    private synchronized void ensureInitialized(Runnable afterInit) {
        if (isReady && tts != null) {
            if (afterInit != null) afterInit.run();
            return;
        }
        if (afterInit != null) {
            pendingActions.add(afterInit);
        }
        if (isInitializing) {
            return;
        }
        startInit(false);
    }

    private synchronized void startInit(boolean useGoogleEngine) {
        isInitializing = true;
        isReady = false;
        final int gen = ++initGeneration;

        if (tts != null) {
            try {
                tts.stop();
                tts.shutdown();
            } catch (Exception ignored) {
                // ignore cleanup errors
            }
            tts = null;
        }

        final Context appContext = getContext().getApplicationContext();
        final Runnable timeoutTask = () -> {
            synchronized (NativeTtsPlugin.this) {
                if (gen != initGeneration || !isInitializing) return;
                isInitializing = false;
                isReady = false;
                drainPending();
            }
        };
        mainHandler.postDelayed(timeoutTask, INIT_TIMEOUT_MS);

        final TextToSpeech.OnInitListener listener = status -> mainHandler.post(() -> {
            synchronized (NativeTtsPlugin.this) {
                if (gen != initGeneration) return;
                mainHandler.removeCallbacks(timeoutTask);

                if (status == TextToSpeech.SUCCESS && tts != null) {
                    configureEngine(tts);
                    isInitializing = false;
                    isReady = true;
                    drainPending();
                } else if (!triedGoogleFallback && !useGoogleEngine) {
                    triedGoogleFallback = true;
                    startInit(true);
                } else {
                    isInitializing = false;
                    isReady = false;
                    drainPending();
                }
            }
        });

        try {
            if (useGoogleEngine) {
                tts = new TextToSpeech(appContext, listener, GOOGLE_TTS_ENGINE);
            } else {
                tts = new TextToSpeech(appContext, listener);
            }
        } catch (Exception e) {
            mainHandler.removeCallbacks(timeoutTask);
            if (!triedGoogleFallback && !useGoogleEngine) {
                triedGoogleFallback = true;
                startInit(true);
            } else {
                isInitializing = false;
                isReady = false;
                drainPending();
            }
        }
    }

    private void configureEngine(TextToSpeech engine) {
        try {
            engine.setAudioAttributes(
                    new AudioAttributes.Builder()
                            .setUsage(AudioAttributes.USAGE_MEDIA)
                            .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                            .build()
            );
        } catch (Exception ignored) {
            // ignore on older/quirky devices
        }

        try {
            activeEngine = engine.getDefaultEngine();
        } catch (Exception ignored) {
            activeEngine = null;
        }

        langStatus = setBestLocale(engine);
        selectBestVoice(engine);

        engine.setOnUtteranceProgressListener(new UtteranceProgressListener() {
            @Override
            public void onStart(String utteranceId) {
                JSObject ret = new JSObject();
                ret.put("utteranceId", utteranceId != null ? utteranceId : "");
                notifyListeners("ttsStart", ret);
            }

            @Override
            public void onDone(String utteranceId) {
                JSObject ret = new JSObject();
                ret.put("utteranceId", utteranceId != null ? utteranceId : "");
                notifyListeners("ttsDone", ret);
            }

            @Override
            @SuppressWarnings("deprecation")
            public void onError(String utteranceId) {
                emitError(utteranceId, TextToSpeech.ERROR);
            }

            @Override
            public void onError(String utteranceId, int errorCode) {
                emitError(utteranceId, errorCode);
            }

            private void emitError(String utteranceId, int errorCode) {
                JSObject ret = new JSObject();
                ret.put("utteranceId", utteranceId != null ? utteranceId : "");
                ret.put("code", errorCode);
                notifyListeners("ttsError", ret);
            }
        });
    }

    private int setBestLocale(TextToSpeech engine) {
        Locale[] candidates = new Locale[]{Locale.US, Locale.UK, Locale.ENGLISH};
        int last = TextToSpeech.LANG_NOT_SUPPORTED;
        for (Locale locale : candidates) {
            try {
                int res = engine.setLanguage(locale);
                last = res;
                if (res >= TextToSpeech.LANG_AVAILABLE) {
                    return res;
                }
            } catch (Exception ignored) {
                // try next locale
            }
        }
        return last;
    }

    private void selectBestVoice(TextToSpeech engine) {
        voiceCount = 0;
        englishCount = 0;
        activeVoiceName = null;
        try {
            Set<Voice> voices = engine.getVoices();
            if (voices == null || voices.isEmpty()) return;
            voiceCount = voices.size();

            Voice localEnUS = null;
            Voice anyEnUS = null;
            Voice localEn = null;
            Voice anyEn = null;

            for (Voice v : voices) {
                if (v == null || v.getLocale() == null) continue;
                String lang = v.getLocale().getLanguage();
                if (!"en".equalsIgnoreCase(lang)) continue;
                englishCount++;
                boolean isUS = "US".equalsIgnoreCase(v.getLocale().getCountry());
                boolean isLocal = !v.isNetworkConnectionRequired();
                if (isUS && isLocal && localEnUS == null) localEnUS = v;
                if (isUS && anyEnUS == null) anyEnUS = v;
                if (isLocal && localEn == null) localEn = v;
                if (anyEn == null) anyEn = v;
            }

            Voice best = localEnUS != null ? localEnUS
                    : anyEnUS != null ? anyEnUS
                    : localEn != null ? localEn
                    : anyEn;
            if (best != null) {
                engine.setVoice(best);
                activeVoiceName = best.getName() + " (" + best.getLocale().toLanguageTag() + ")";
            }
        } catch (Exception ignored) {
            // keep default locale voice
        }
    }

    private synchronized void drainPending() {
        List<Runnable> copy = new ArrayList<>(pendingActions);
        pendingActions.clear();
        for (Runnable r : copy) {
            mainHandler.post(r);
        }
    }

    private List<String> splitLongText(String text) {
        List<String> chunks = new ArrayList<>();
        String clean = text.trim();
        if (clean.length() <= MAX_CHUNK_CHARS) {
            if (!clean.isEmpty()) chunks.add(clean);
            return chunks;
        }
        int start = 0;
        while (start < clean.length()) {
            int end = Math.min(start + MAX_CHUNK_CHARS, clean.length());
            if (end < clean.length()) {
                int split = Math.max(
                        Math.max(clean.lastIndexOf(". ", end), clean.lastIndexOf("! ", end)),
                        Math.max(clean.lastIndexOf("? ", end), clean.lastIndexOf(" ", end))
                );
                if (split > start + 200) {
                    end = split + 1;
                }
            }
            String part = clean.substring(start, end).trim();
            if (!part.isEmpty()) chunks.add(part);
            start = end;
        }
        return chunks;
    }

    @PluginMethod
    public void speak(PluginCall call) {
        final String text = call.getString("text", "");
        if (text == null || text.trim().isEmpty()) {
            call.reject("읽을 텍스트가 비어 있습니다.");
            return;
        }
        final float rawRate = call.getFloat("rate", 0.95f);
        final float rate = Math.max(0.5f, Math.min(2.0f, rawRate));
        final String utteranceId = call.getString("utteranceId", "utt-" + System.currentTimeMillis());

        ensureInitialized(() -> {
            if (!isReady || tts == null) {
                call.reject("Android TTS 엔진을 초기화하지 못했습니다.");
                return;
            }
            try {
                tts.setSpeechRate(rate);
                tts.setPitch(1.0f);

                List<String> chunks = splitLongText(text);
                if (chunks.isEmpty()) {
                    call.reject("읽을 텍스트가 비어 있습니다.");
                    return;
                }

                Bundle params = new Bundle();
                params.putFloat(TextToSpeech.Engine.KEY_PARAM_VOLUME, 1.0f);

                int lastStatus = TextToSpeech.SUCCESS;
                for (int i = 0; i < chunks.size(); i++) {
                    boolean isLast = (i == chunks.size() - 1);
                    String chunkId = isLast ? utteranceId : (utteranceId + "-p" + i);
                    int mode = (i == 0) ? TextToSpeech.QUEUE_FLUSH : TextToSpeech.QUEUE_ADD;
                    int res = tts.speak(chunks.get(i), mode, params, chunkId);
                    if (res != TextToSpeech.SUCCESS) {
                        lastStatus = res;
                        break;
                    }
                }

                if (lastStatus == TextToSpeech.SUCCESS) {
                    JSObject ret = new JSObject();
                    ret.put("queued", true);
                    ret.put("utteranceId", utteranceId);
                    call.resolve(ret);
                } else {
                    call.reject("Android TTS 재생 요청에 실패했습니다 (code=" + lastStatus + ").");
                }
            } catch (Exception e) {
                call.reject("Android TTS 오류: " + e.getMessage());
            }
        });
    }

    @PluginMethod
    public void stop(PluginCall call) {
        if (tts != null) {
            try {
                tts.stop();
            } catch (Exception ignored) {
                // ignore
            }
        }
        call.resolve();
    }

    @PluginMethod
    public void getDiagnostics(PluginCall call) {
        ensureInitialized(() -> {
            JSObject ret = new JSObject();
            ret.put("supported", isReady);
            ret.put("native", true);
            ret.put("engine", activeEngine);
            ret.put("voiceCount", voiceCount);
            ret.put("englishCount", englishCount);
            ret.put("voiceName", activeVoiceName);
            ret.put("langStatus", langStatus);
            call.resolve(ret);
        });
    }

    @Override
    protected void handleOnDestroy() {
        mainHandler.removeCallbacksAndMessages(null);
        if (tts != null) {
            try {
                tts.stop();
                tts.shutdown();
            } catch (Exception ignored) {
                // ignore
            }
            tts = null;
        }
        super.handleOnDestroy();
    }
}
