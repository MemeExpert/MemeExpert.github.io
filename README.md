# Hatchii

Open a photo and see it redrawn as thousands of small moving hatches: water flows, grass sways, leaves rustle and clouds drift. If there are people in it, their hair and clothes move in the wind and they breathe. It runs in the browser in plain WebGL 2, and photos never leave your device. The public site counts visits and video exports with [GoatCounter](https://www.goatcounter.com), without cookies.

Try it at https://memeexpert.github.io.

To run your own copy, use `npm start` (nothing to install) and open http://localhost:5188. The pages are plain files, so any web host can serve them.

## Keys

Everything has a button or slider. These are shortcuts.

| Key | |
| --- | --- |
| X, C | Wider, taller hatches (with Shift: narrower, shorter) |
| W | Wind |
| B | With or without hatches |
| E | Edit flow (Esc when done) |
| Ctrl+Z, Ctrl+Y | Undo and redo, while editing |
| M | Show what everything is taken for |
| H | Hide the controls |

`?cell=6x8` in the address sets the hatch size to start at, and `?photo=ocean` the example.

## Scenes and materials

A scene is a photo plus a material map that says what each part is made of: flowing water, open water, tall grass, blades of grass, leaves, sky, or still. Each material's motion is written once, in `src/materials.js`, and works in every scene.

When you open a photo, a small image-recognition model works out what is in it, in your browser. It is a 7 MB download, fetched the first time you pick a photo. If it can't be had, colour rules stand in. Rain or snow that shows clearly in the photo is lifted off it and set falling. Press Edit flow to correct any of this. Shift+click fills a patch. When run with `npm start`, the editor also has a Save button, which adds the photo and its map to the examples in `photos/`.

Arrows show which way the water runs, guessed from its banks and streaks. To correct it, press Set direction and drag along the water: nearby water turns that way and blends into the rest. Shift+drag turns all of it.

## Files

- `src/strokes.js`: draws the hatches. Everything about the look is here.
- `src/gl.js`: a small WebGL helper.
- `src/glsl.js`: shader code the scenes share, including the wind.
- `src/materials.js`: every material and how it moves. Add new ones here.
- `src/motion.js`: the shader built from the materials.
- `src/recognise.js`, `recogniser/`: tells sky, trees, grass, water and people apart with image-recognition models.
- `src/people.js`: moves hair and clothes, and makes people breathe.
- `src/guess.js`: sorts a photo from colour alone, as a stand-in for the models and for fine detail.
- `src/map.js`, `src/paint.js`: the material map and its editor.
- `src/whitewater.js`: finds waterfalls by their look, which the model has no word for.
- `src/refine.js`: corrects a map from the photo: water runs over leaves in a waterfall, leaves beside it stir softly, and treetops stay out of the sky.
- `src/flow.js`: which way flowing water runs.
- `src/app.js`, `src/scenes.js`: the page and its controls, and loading photos.
- `src/falling.js`: finding rain and snow in a photo, and letting it fall.
- `src/video.js`, `src/mp4.js`: saving a looping video.
- `src/backdrop.js`: a moving photo, ready for the hatches.
- `src/blades.js`: finds the separate blades in a close-up of grass.
- `publish.mjs`: copies the committed site into its GitHub Pages repo, stamped with a version.
- `src/direction.js`: finds which way a photo's texture runs.

To draw another scene in hatches, write a shader that ends with `writeScene(linearColour, angle, weight)`, draw it into `painter.sceneTarget(width, height)`, and pass that to `StrokeLayer.render`. A weight of 0 means no direction, and those cells use dots.

## Licence

MIT: use it, change it and sell what you make with it, but keep the copyright notice in `LICENSE` with any copy of the code. If you use it in a game or a video, a credit to [MemeExpert](https://github.com/MemeExpert) would be appreciated.

The `recogniser` folder is by Google, under the Apache License 2.0; see its README.

The photos are not mine. They are CC0, free for any use; see `photos/CREDITS.md`.
