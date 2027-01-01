# Turns audio into the speech embeddings the classifier reads, with rooms and noise mixed in.
import glob, multiprocessing as mp, os, random, sys, numpy as np, soundfile as sf
from scipy.signal import fftconvolve, lfilter
T = sys.argv[1]
RATE, FRAMES = 16000, 16
SPAN = 12400 + (FRAMES - 1) * 1280
def files(pattern):
    return sorted(glob.glob(T + "/" + pattern, recursive=True))
def split(paths):
    held = paths[::10]
    return [p for p in paths if p not in set(held)], held
libri = files("dl/libri100/**/*.flac")
noise_tr, noise_te = split(files("dl/musan/musan/noise/**/*.wav"))
music_tr, music_te = split(files("dl/musan/musan/music/rfm/**/*.wav"))
talk_tr, talk_te = split(files("dl/musan/musan/speech/**/*.wav"))
dev = files("dl/libridev/**/*.flac")
rir_tr, rir_te = split(files("dl/rirs/RIRS_NOISES/simulated_rirs/*/*/*.wav"))
session = None
def start():
    global session
    import onnxruntime as ort
    o = ort.SessionOptions(); o.intra_op_num_threads = 1
    session = ort.InferenceSession(T + "/work/embedding.onnx", o, providers=["CPUExecutionProvider"])
def embed(batch):
    return session.run(None, {"samples:0": batch.astype(np.float32)})[0][:, :, 0, :]
def read(path):
    a, rate = sf.read(path, dtype="float32", always_2d=True)
    assert rate == RATE, path
    return a[:, 0]
def stretch(a, n, r):
    if len(a) < n:
        a = np.tile(a, n // max(len(a), 1) + 1)
    at = r.randrange(len(a) - n + 1)
    return a[at : at + n]
def fan(n, rng):
    white = rng.standard_normal(n)
    low = lfilter([1], [1, -rng.uniform(0.9, 0.995)], white)
    t = np.arange(n) / RATE
    hum = sum(np.sin(2 * np.pi * rng.uniform(80, 900) * t) * rng.uniform(0, 0.15) for _ in range(3))
    return low / (low.std() + 1e-9) + hum + 0.2 * white
def heard(clip, r, rng, test, length=SPAN, after=0):
    """Audio as a microphone across a room would give it, the phrase ending `after` samples before its end."""
    noises, musics, talks, rirs = (noise_te, music_te, talk_te, rir_te) if test else (noise_tr, music_tr, talk_tr, rir_tr)
    speed = r.uniform(0.9, 1.1)
    clip = np.interp(np.arange(0, len(clip) - 1, speed), np.arange(len(clip)), clip)
    if r.random() < 0.8:
        rir = read(r.choice(rirs))
        peak = int(np.argmax(np.abs(rir)))
        clip = fftconvolve(clip, rir[peak:peak + RATE // 2] / (np.abs(rir[peak]) + 1e-9))[: len(clip) + 2000]
    window = np.zeros(length)
    end = length - after - int(r.uniform(0.0, 0.25) * RATE)
    part = clip[-end:]
    window[end - len(part) : end] = part
    loud = np.sqrt(np.mean(part ** 2)) + 1e-9
    kind = r.random()
    if kind < 0.9:
        if kind < 0.3:
            n, snr = fan(length, rng), r.uniform(0, 25)
        elif kind < 0.5:
            n, snr = stretch(read(r.choice(noises)), length, r), r.uniform(0, 25)
        elif kind < 0.7:
            n, snr = stretch(read(r.choice(musics)), length, r), r.uniform(3, 25)
        else:
            n, snr = stretch(read(r.choice(talks)), length, r), r.uniform(8, 25)
        window = window + n * loud / (np.sqrt(np.mean(n ** 2)) + 1e-9) * 10 ** (-snr / 20)
    window = window + fan(length, rng) * 10 ** (r.uniform(-85, -60) / 20)
    # The app pads with digital silence when it has just started listening.
    lead = end - len(part)
    if lead > 0 and r.random() < 0.15:
        window[: r.randrange(lead)] = 0
    return window / (np.abs(window).max() + 1e-9) * 10 ** (r.uniform(-42, -1) / 20)
def augmented(job):
    paths, times, test, seed = job
    r, rng = random.Random(seed), np.random.default_rng(seed)
    out = [heard(read(p), r, rng, test) for p in paths for _ in range(times)]
    return embed(np.stack(out)).astype(np.float16)
def whole(job):
    path, seed = job
    r, rng = random.Random(seed), np.random.default_rng(seed)
    a = read(path)
    if len(a) < SPAN:
        a = np.pad(a, (SPAN - len(a), 0))
    if r.random() < 0.5:
        a = a + fan(len(a), rng) * (np.sqrt(np.mean(a ** 2)) + 1e-9) * 10 ** (-r.uniform(0, 30) / 20)
    a = a / (np.abs(a).max() + 1e-9) * 10 ** (r.uniform(-35, -1) / 20)
    n = 12400 + ((len(a) - 12400) // 1280) * 1280
    return embed(a[None, :n])[0].astype(np.float16)
TAIL = 8 * 1280
def streamed(job):
    """Held-out phrases with room noise running on after them, scored as the app slides."""
    path, seed = job
    r, rng = random.Random(seed), np.random.default_rng(seed)
    return embed(heard(read(path), r, rng, True, SPAN + 2 * TAIL, TAIL)[None])[0].astype(np.float16)
def quiet(seed):
    r, rng = random.Random(seed), np.random.default_rng(seed)
    a = fan(30 * RATE, rng) if r.random() < 0.8 else rng.standard_normal(30 * RATE)
    a = a / np.abs(a).max() * 10 ** (r.uniform(-70, -12) / 20)
    return embed(a[None, : 12400 + ((len(a) - 12400) // 1280) * 1280])[0].astype(np.float16)
def long(pool, name, paths):
    parts = pool.map(whole, [(p, i) for i, p in enumerate(paths)], 4)
    np.save(f"{T}/work/{name}.npy", np.concatenate(parts))
    np.save(f"{T}/work/{name}.len.npy", np.array([len(p) for p in parts]))
    print(name, len(paths), sum(len(p) for p in parts) * 0.08 / 3600, "h", flush=True)
def short(pool, name, paths, times, test):
    jobs = [(paths[i : i + 16], times, test, i) for i in range(0, len(paths), 16)]
    out = np.concatenate(pool.map(augmented, jobs, 1))
    np.save(f"{T}/work/{name}.npy", out)
    print(name, out.shape, flush=True)
if __name__ == "__main__":
    assert libri and noise_tr and music_tr and talk_tr and dev and rir_tr
    def synth(kind, test):
        return [p for p in files(f"work/synth/{kind}/*.wav") if (int(os.path.basename(p)[1:5]) % 10 == 0) == test]
    with mp.Pool(12, initializer=start) as pool:
        short(pool, "pos_train", synth("pos", False), 14, False)
        short(pool, "pos_test", synth("pos", True), 4, True)
        short(pool, "neg_train", synth("neg", False), 5, False)
        short(pool, "neg_test", synth("neg", True), 4, True)
        np.save(f"{T}/work/pos_stream.npy", np.stack(pool.map(streamed, [(p, i) for i, p in enumerate(synth("pos", True) * 2)], 16)))
        np.save(f"{T}/work/fans.npy", np.concatenate(pool.map(quiet, range(2000), 4)))
        long(pool, "libri", libri)
        long(pool, "musan_train", noise_tr + music_tr + talk_tr)
        long(pool, "musan_test", noise_te + music_te + talk_te)
        long(pool, "dev", dev)
