# The recogniser

Tells sky, trees, grass, water and so on apart in a photo, in the visitor's own browser, and finds people. None of this folder is ours. All of it is by Google, under the Apache License 2.0 (see `LICENSE` here).

- `scenes.tflite`: DeepLabV3+ with a MobileNetEdgeTPUV2-XS backbone, trained on 31 of the ADE20K scene labels, from the [TensorFlow EdgeTPU vision models](https://github.com/tensorflow/models/tree/master/official/projects/edgetpu/vision). Unchanged; downloaded by way of [NXP's copy](https://huggingface.co/nxp/deeplabv3-ade20k-imx).
- `faces.tflite`: BlazeFace (short range), from [MediaPipe](https://ai.google.dev/edge/mediapipe/solutions/vision/face_detector). Only says whether there is a face close up; it does not know whose. Unchanged.
- `people.tflite`: selfie multiclass segmentation (256 by 256), from [MediaPipe](https://ai.google.dev/edge/mediapipe/solutions/vision/image_segmenter). Tells hair, skin, faces and clothes apart, and is only fetched for photos with people in them. Unchanged.
- The other files: [LiteRT.js](https://ai.google.dev/edge/litert/web) 2.6.0 (`@litertjs/core` and `@litertjs/wasm-utils`), which runs it. Changed in two ways: `litert.js` loads `wasm-utils.js` from beside it, and the links to source maps are gone.
