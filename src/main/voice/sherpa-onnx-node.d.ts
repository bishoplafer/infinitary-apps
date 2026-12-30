/** The part of sherpa-onnx-node, which ships no types, that the voice helper calls. */
declare module "sherpa-onnx-node" {
  type OfflineStream = {
    acceptWaveform(wave: { samples: Float32Array; sampleRate: number }): void;
  };
  type OfflineRecognizer = {
    createStream(): OfflineStream;
    decodeAsync(stream: OfflineStream): Promise<{ text: string }>;
  };
  const sherpa: {
    OfflineRecognizer: {
      createAsync(config: {
        featConfig: { sampleRate: number; featureDim: number };
        modelConfig: {
          transducer: { encoder: string; decoder: string; joiner: string };
          tokens: string;
          modelType: "nemo_transducer";
          numThreads: number;
          provider: "cpu";
        };
      }): Promise<OfflineRecognizer>;
    };
  };
  export default sherpa;
}
