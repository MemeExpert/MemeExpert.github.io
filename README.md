# Stroke scenes

Moving backgrounds redrawn as a grid of small strokes that follow the scene, with pixel sprites on top. Plain WebGL 2 and JavaScript, with no libraries.

See it live at https://memeexpert.github.io.

To run your own copy, use `npm start` (nothing to install) and open:

- http://localhost:5188 for still photos set moving
- http://localhost:5188/walk.html for a live scrolling scene with a character walking through it
- http://localhost:5188/characters.html for one character in five foreground styles over the river

## Keys

| Walking scene | |
| --- | --- |
| WASD or arrows | Walk (it walks by itself until you press one) |
| G | Grid of strokes: fixed to the world, fixed to the screen, or camera snapped to cells |
| B | Strokes, or the plain scene underneath |
| F | Sprites on or off |
| V | Sway: full, half or still |

| Photos | |
| --- | --- |
| 1 to 9 | Pick the scene |
| E | Edit the material map |
| M | Show the material map |
| W | Wind: breeze, strong, calm |
| B | Strokes, or the photo underneath |
| H | Hide the text |

| Characters | |
| --- | --- |
| 0 | All styles side by side |
| 1 to 5 | One style, walking |
| A and D, or arrows | Walk |
| B | Strokes, or the photo underneath |
| H | Hide the text |

On every page, X makes the stroke cells wider and C makes them taller; with Shift they get narrower and shorter, down to 3 pixels and up to 32. To start at a size, add it to the address, as in `?cell=6x8`. The default is `CELL` in `src/strokes.js`.

## Scenes and materials

A scene is a photo plus a material map that says what each part is made of: flowing water, open water, grass, close-up grass, leaves, sky, or still. Each material's motion is written once, in `src/materials.js`, and works in every scene.

To add a scene, drop a photo on the photo page. It gets a first guess at its map. Press E to correct it with the brush, then Save, which writes the photo, its map and its entry in `photos/scenes.json`. Arrows show which way the water runs, guessed from its banks and streaks. To correct it, press Bend flow and drag along the water: nearby water turns that way and blends into the rest. Shift+drag turns all of it. Shift+click fills a patch.

## Files

- `src/strokes.js`: the stroke layer. Everything about the look is here.
- `src/gl.js`: a small WebGL helper.
- `src/glsl.js`: shader code the scenes share, including the wind.
- `src/world.js`, `src/sprites.js`, `src/main.js`: the walking scene, its sprites and its controls.
- `src/materials.js`: every material and how it moves. Add new ones here.
- `src/motion.js`: the shader built from the materials.
- `src/map.js`, `src/guess.js`, `src/paint.js`: the material map, the first guess at it, and the editor.
- `src/flow.js`: which way flowing water runs.
- `src/photo.js`, `src/scenes.js`: the photo page, and loading scenes.
- `src/characters.js`, `src/walker.js`, `src/styles.js`: the characters page, the character as a set of shapes, and the styles that draw it.
- `src/backdrop.js`: a moving photo, shared by the photo and characters pages.
- `src/blades.js`: finds the separate blades in a close-up of grass.
- `src/direction.js`: finds which way a photo's texture runs.

The pages are plain files, so any web host can serve them. There, Save in the map editor downloads the map instead.

To draw another scene through the strokes, write a shader that ends with `writeScene(linearColour, angle, weight)`, draw it into `painter.sceneTarget(width, height)`, and pass that to `StrokeLayer.render`. A weight of 0 means no direction, and those cells use dots.

## Licence

MIT: use it, change it and sell what you make with it, but keep the copyright notice in `LICENSE` with any copy of the code. If you use it in a game or a video, a credit to [MemeExpert](https://github.com/MemeExpert) would be appreciated.

The photos are not mine. They are CC0, free for any use; see `photos/CREDITS.md`.
