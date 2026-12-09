# Daydream Cinema website

Plain HTML, CSS and JavaScript. No build step.

## Where things live
- `index.html`: page structure for all tabs: Now showing, Cast (`#characters`), Sets (`#worlds`), Cinema (`#cinema`), Shop (`#store`). The logo goes to the home wall (`#home`)
- `css/style.css`: all styling; color and font tokens at the top
- `js/main.js`: content and interactions
  - `FILMS`: now showing posters, blurbs, showtimes
  - `CELL_COUNT`, `CELLS`, `SCENES`: screening wall boxes and their videos
  - `BLOBS`, `ITEMS`: blob profiles and store items
- `assets/`: images, posters, room stills, character cutouts, scene videos
- `js/worlds.js`: the Sets tab, a full-screen slideshow. Each set plays its video full screen; its 3 renders are thumbnails to swap in a still; Next / arrow keys / swipe zoom to the next set. `#worlds/<slug>` links to one set. Each set lives in `assets/sets/<slug>/` as `shot-1..3.jpg`, `thumb-1..3.jpg` and `video.mp4`; add it to the `SETS` list with a title, "inspired by" and one line.
- `assets/echo-wardrobe/1.0.0/`: Echo's wardrobe picker, copied unchanged from the echo-wardrobe handoff. Opened from the "Explore Echo's wardrobe" button on the Cast tab (`#wardrobe`). Don't edit files inside it; to update, copy in a new versioned folder and change the iframe `data-src` in `index.html`.

- `js/cinema3d.js` + `css/cinema3d.css`: the "Explore in 3D" 360 explorer at the bottom of the Cinema tab. A 360 panorama (`assets/cinema3d/auditorium-360-v2.jpg`; the first render is kept as `auditorium-360.jpg`) where some props are shown grey. Hover a prop to preview its texture, click it to open its textured GLB in a 3D viewport to orbit around, which can also show each PBR map (base color, normal, roughness, metallic) on its own. The corner button makes the panorama full screen. Set everything in `CINEMA3D` at the top of the file:
  - `grey`: optional copy of the panorama with the props painted grey in Photoshop (same size). Without it the page greys a soft oval around each prop.
  - `items`: each prop's `box` (left, top, right, bottom in panorama pixels), name and `glb` path.
  - Models: export from Substance 3D Painter as glTF (PBR Metal Roughness). Either one `.glb`, or a `.gltf` with its `.bin` and texture files in one folder (the projector is in `assets/cinema3d/projector/`). The barrel in `assets/cinema3d/barrel/` was converted from Painter's USD export (`barrel.usd` + `barrel.geo.usd` + `barrel.material.usda` + textures) into glTF, since browsers can't load USD. The three-seat row in `assets/cinema3d/seats/` was converted the same way. Until a model file exists the viewer says "3D model coming soon". Map buttons (Normal, Roughness, Metallic) only show when the model has that map.
  - Viewer lighting: `hdri` is Substance 3D Painter's default "Panorama" environment, downscaled to `assets/cinema3d/panorama.hdr`; `exposure` brightens or darkens it (1 = Painter's 0 EV). It's an Adobe starter asset, so check it's OK to publish before the site goes public.
  - The same viewer opens from the Shop: an item in `ITEMS` (js/main.js) with `model:"…gltf"` gets a "View in 3D" photo button. The backpack (`assets/cinema3d/backpack/`) was converted from Painter's USD export; its shop photo `assets/merch/web/backpack.jpg` is a render of the model on white.
  - three.js loads from jsDelivr through the import map in `index.html`.

## Adding more theater boxes
Drop new mp4s in `assets/videos/`, add their paths to `SCENES`, raise `CELL_COUNT` for more boxes. Videos are spread across the boxes automatically.
