# Freeze Google's speech_embedding TF1 module (Apache 2.0) with a raw-audio input.
import tensorflow as tf, numpy as np
tf.compat.v1.disable_eager_execution()
with tf.Graph().as_default() as g:
    with tf.compat.v1.Session() as s:
        meta = tf.compat.v1.saved_model.load(s, [], "../dl/embedding/m")
        for k, sig in meta.signature_def.items():
            print(k, {n: v.name for n, v in sig.inputs.items()}, {n: v.name for n, v in sig.outputs.items()})
        sig = meta.signature_def["default"]
        x = next(iter(sig.inputs.values())).name
        y = next(iter(sig.outputs.values())).name
        frozen = tf.compat.v1.graph_util.convert_variables_to_constants(s, g.as_graph_def(), [y.split(":")[0]])
        a = np.random.RandomState(0).uniform(-0.1, 0.1, (1, 32000)).astype(np.float32)
        out = s.run(y, {x: a})
        print(x, y, out.shape)
        np.save("ref.npy", out)
        open("io.txt", "w").write(x + " " + y)
open("frozen.pb", "wb").write(frozen.SerializeToString())
