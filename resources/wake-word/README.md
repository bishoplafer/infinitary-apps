# The wake phrase's models

The wall view hears “hey first mate” with these two files, run by `src/main/voice/wakeEar.ts` (docs/view.md, "The wake phrase").

- `embedding.onnx`: Google's [speech_embedding](https://www.kaggle.com/models/google/speech-embedding) (Apache-2.0, `LICENSE` beside it), converted to ONNX with a raw audio input.
- `hey_first_mate.onnx`: a small classifier over 16 of those embeddings, trained for this app.

No openWakeWord phrase model is shipped or was used: those are licensed CC BY-NC-SA.
No recording of a person using the app was used.

## What the classifier learned from

| Data | Used for | Licence |
| --- | --- | --- |
| Speech from [Piper](https://github.com/OHF-Voice/piper1-gpl)'s `en_US-libritts_r-medium` voice | the phrase and its near phrases | voice trained on [LibriTTS-R](https://www.openslr.org/141/), CC BY 4.0; its model card says it was fine-tuned from Piper's `lessac` voice, whose recordings carry a research-only licence |
| Speech from [Kokoro-82M](https://huggingface.co/hexgrad/Kokoro-82M) | the phrase and its near phrases | Apache-2.0 |
| [LibriSpeech](https://www.openslr.org/12/) `train-clean-100` and `dev-clean` | talk that is not the phrase; `dev-clean` only for scoring | CC BY 4.0 |
| [MUSAN](https://www.openslr.org/17/) noise and speech | background sound | Creative Commons and US public domain, listed file by file in the corpus |
| MUSAN music, the `rfm` folder only (Kevin MacLeod) | background sound | CC BY 3.0 |
| [Simulated room impulse responses](https://www.openslr.org/28/) (OpenSLR 28) | how a room colours a voice | Apache-2.0, as OpenSLR lists the set |
| Fan and white noise made by the script | background sound | none needed |

MUSAN's other music folders hold share-alike recordings and were left out.
The Piper and Kokoro programs make the voices only and are not shipped.

## How it scored

Scored on synthetic voices and recordings that training never saw, at a score of 0.5 twice in a row, which `wakeEar.ts` uses:

- 98.5% of held-out phrases heard, each spoken into simulated rooms with noise.
- No false wake in 3.9 hours of LibriSpeech `dev-clean` or 7.7 hours of held-out MUSAN noise, music and speech.
- 3.3% of held-out near phrases, such as "hey first", pass that score in at least one window.

These are simulations. A person's own voice, a real room and a real microphone are measured on the device.

## Training it again

The scripts are in `scripts/wake-word/`.
They take one working folder, `$T`, holding the downloads in `$T/dl/` under the paths the scripts name, and write to `$T/work/`.
Run `convert.py` from `$T/work` with TensorFlow 2.15, which writes the embedding model frozen as `frozen.pb` and its input and output names as `io.txt`.
Turn that into the ONNX model the next scripts read, with `tf2onnx` 1.16.1, `onnx` 1.16.2 and `setuptools` below 70 on Python 3.11:

```sh
cd "$T/work" && read X Y < io.txt
python -m tf2onnx.convert --graphdef frozen.pb --inputs "$X" --outputs "$Y" --opset 17 --output embedding.onnx
```

Then run `synth.py $T` with `piper-tts` 1.9 and `kokoro-onnx` 0.7, `features.py $T` with `onnxruntime`, and `train.py $T` with PyTorch 2.16.
Every tenth synthetic voice is never trained on; those score the model.
