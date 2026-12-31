# The recogniser

Tells sky, trees, grass, water and so on apart in a photo, in the visitor's own browser. None of this folder is ours. Both parts are by Google, under the Apache License 2.0 (see `LICENSE` here).

- `scenes.tflite`: DeepLabV3+ with a MobileNetEdgeTPUV2-XS backbone, trained on 31 of the ADE20K scene labels, from the [TensorFlow EdgeTPU vision models](https://github.com/tensorflow/models/tree/master/official/projects/edgetpu/vision). Unchanged; downloaded by way of [NXP's copy](https://huggingface.co/nxp/deeplabv3-ade20k-imx).
- The other files: [LiteRT.js](https://ai.google.dev/edge/litert/web) 2.6.0 (`@litertjs/core` and `@litertjs/wasm-utils`), which runs it. Changed in two ways: `litert.js` loads `wasm-utils.js` from beside it, and the links to source maps are gone.
