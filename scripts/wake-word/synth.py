# Synthetic voices only: "hey first mate" and the near phrases that must not wake the app.
import multiprocessing as mp, random, sys, numpy as np, soundfile as sf, os
from scipy.signal import resample_poly
T = sys.argv[1]
POS = ["hey first mate", "Hey, first mate.", "Hey first mate!", "hey firstmate", "Hey first mate?", "Hey, firstmate,"]
NEG = ["hey", "first mate", "hey first", "first mate, are you there", "hey there mate", "hey first date", "hey best mate",
 "the first mate said no", "hey Siri", "hey Google", "okay first make it", "they first made it", "hey fist fight",
 "hey firstly", "the first match", "a first rate day", "hey, wait", "hey there", "thirst mate", "hey, Kate",
 "they were first mates", "say it first, mate", "hey, what's up first", "hey forty eight", "hey first name", "his first mistake",
 "hey fir tree made", "a fresh start", "hello first mate", "hey third mate"]
g = None
def init():
    global g
    import onnxruntime as ort
    real = ort.InferenceSession
    def one(*a, **k):
        o = ort.SessionOptions(); o.intra_op_num_threads = 1; o.inter_op_num_threads = 1
        k["sess_options"] = o
        return real(*a, **k)
    ort.InferenceSession = one
    from piper import PiperVoice, SynthesisConfig
    from kokoro_onnx import Kokoro
    g = (PiperVoice.load(T + "/dl/piper/en_US-libritts_r-medium.onnx"), SynthesisConfig,
         Kokoro(T + "/dl/kokoro/kokoro-v1.0.onnx", T + "/dl/kokoro/voices-v1.0.bin"))
def save(path, a, rate):
    a = resample_poly(a, 16000, rate).astype(np.float32)
    loud = np.flatnonzero(np.abs(a) > 0.02 * np.abs(a).max())
    a = a[max(loud[0] - 160, 0): loud[-1] + 160]
    sf.write(path, a / max(np.abs(a).max(), 1e-6) * 0.9, 16000, subtype="PCM_16")
def piper(job):
    path, text, speaker, seed = job
    r = random.Random(seed)
    voice, Config, _ = g
    cfg = Config(speaker_id=speaker, length_scale=r.uniform(0.75, 1.4), noise_scale=r.uniform(0.4, 0.9), noise_w_scale=r.uniform(0.5, 1.0))
    chunks = list(voice.synthesize(text, syn_config=cfg))
    save(path, np.concatenate([c.audio_float_array for c in chunks]), chunks[0].sample_rate)
def kokoro(job):
    path, text, voice, speed = job
    a, rate = g[2].create(text, voice=voice, speed=speed, lang="en-us" if voice[0] == "a" else "en-gb")
    save(path, a, rate)
if __name__ == "__main__":
    from kokoro_onnx import Kokoro
    voices = [v for v in Kokoro(T + "/dl/kokoro/kokoro-v1.0.onnx", T + "/dl/kokoro/voices-v1.0.bin").get_voices() if v[0] in "ab"]
    os.makedirs(T + "/work/synth/pos", exist_ok=True); os.makedirs(T + "/work/synth/neg", exist_ok=True)
    r = random.Random(1)
    # Speakers and voices divisible by ten are never trained on: they score the model.
    pj = [(f"{T}/work/synth/pos/p{s:04d}_{i}.wav", r.choice(POS), s, r.random()) for s in range(904) for i in range(8)]
    pj += [(f"{T}/work/synth/neg/p{s:04d}_{i}.wav", r.choice(NEG), s, r.random()) for s in range(904) for i in range(9)]
    kj = [(f"{T}/work/synth/pos/k{n:04d}_{i}.wav", r.choice(POS), v, r.uniform(0.75, 1.3)) for n, v in enumerate(voices) for i in range(30)]
    kj += [(f"{T}/work/synth/neg/k{n:04d}_{i}.wav", t, v, r.uniform(0.8, 1.25)) for n, v in enumerate(voices) for i, t in enumerate(NEG)]
    with mp.Pool(12, initializer=init) as p:
        list(p.imap_unordered(piper, pj, 20)); print("piper", len(pj), flush=True)
        list(p.imap_unordered(kokoro, kj, 4)); print("kokoro", len(kj), "voices", voices)
