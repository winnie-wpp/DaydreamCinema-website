/* ===== Cinema tab: 360 explorer + PBR model viewer =====
   A 360 panorama of the main auditorium. A few props in it are shown untextured (grey).
   Hover one to preview its texture, click it to open its textured GLB
   in a 3D viewport to orbit around, where each PBR map can be shown on its own.

   To set up the scene, edit CINEMA3D below:
   - pano:  the full-color equirectangular image (2:1).
   - grey:  optional copy of the same image with the hunt props painted grey in Photoshop.
            Leave it null and the page greys each prop's box itself (softer, less exact).
   - items: one entry per prop.
       box:   [left, top, right, bottom] in pixels of the pano image, loosely around the prop.
              With a Photoshopped grey image the box only needs to contain the prop, because
              the two images are identical everywhere else.
       glb:   the textured model, exported from Substance 3D Painter as glTF (PBR Metal Roughness),
              either one .glb or a .gltf with its .bin and texture files next to it. */
const CINEMA3D = {
  pano: "assets/cinema3d/auditorium-360-v2.jpg",
  /* the first render is kept at assets/cinema3d/auditorium-360.jpg; to go back to it, point pano there and
     use its boxes: seats [1775, 1085, 1985, 1250], projector [1640, 945, 1730, 1065], barrel [2465, 1155, 2578, 1265] */
  grey: null,   /* e.g. "assets/cinema3d/auditorium-360-grey.jpg" */
  /* lighting for the model viewer: Substance 3D Painter's default "Panorama" HDRI, cut to 1024x512 .hdr
     (the original is in Painter at Contents/Resources/starter_assets/environments/Exterior/Panorama.exr) */
  hdri: "assets/cinema3d/panorama.hdr",
  envRotation: 90,   /* degrees; 90 here lines the sun up with Painter's Environment Rotation 0 */
  exposure: 1,   /* brightness: 1 = Painter's 0 EV, raise it if the model looks dark */
  toneMapping: "linear",   /* "linear" like Painter's viewport, or "neutral" to soften bright highlights */
  size: [4096, 2048],
  start: {x: 2200, y: 1050, fov: 35},   /* where the camera looks first, in pano pixels; fov = zoom (lower is closer, 30 to 85) */
  items: [
    {
      id: "seats",
      name: "Three-seat row",
      box: [1750, 985, 1960, 1140],   /* the red velvet row with the blanket, behind the reel table */
      glb: "assets/cinema3d/seats/seats.gltf"   /* converted from Painter's USD export */
    },
    {
      id: "projector",
      name: "Projector",
      box: [1625, 855, 1705, 935],
      glb: "assets/cinema3d/projector/projector.gltf"   /* .gltf + its .bin (and any textures) in one folder works too */
    },
    {
      id: "barrel",
      name: "Barrel",
      box: [2535, 1045, 2642, 1160],   /* the big sketched barrel at the front of the stage */
      glb: "assets/cinema3d/barrel/barrel.gltf"   /* converted from Painter's USD export */
    }
  ]
};

import * as THREE from "three";

const root = document.getElementById("hunt");
if(root) setup();

function setup(){
const [W, H] = CINEMA3D.size;
const items = CINEMA3D.items;
try{ localStorage.removeItem("dc-hunt-found"); }catch(_){}   /* old hunt progress: props now always start grey */
const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;

const view = root.querySelector(".hunt-view");
const tip = root.querySelector(".hunt-tip");
const loading = root.querySelector(".hunt-loading");

/* ---------- panorama ---------- */
let renderer, scene, camera, sphere, uniforms, started = false, visible = false, raf = 0;
let lon = CINEMA3D.start.x / W * Math.PI * 2, theta = CINEMA3D.start.y / H * Math.PI, fov = CINEMA3D.start.fov;
let tween = null, idle = true, hover = null;
const reveal = items.map(() => 0);
const glow = items.map(() => 0);   /* hover highlight ring, 0..1 */
const MAX = 8;

function start(){
  started = true;
  renderer = new THREE.WebGLRenderer({antialias: true});
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  view.prepend(renderer.domElement);
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(fov, 1, 1, 1100);
  const loader = new THREE.TextureLoader();
  const tex = src => { const t = loader.load(src, () => { loading.hidden = true; }); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; };
  const color = tex(CINEMA3D.pano);
  const boxes = Array.from({length: MAX}, (_, i) => {
    const b = items[i] ? items[i].box : [0,0,0,0];
    return new THREE.Vector4(b[0] / W, b[1] / H, b[2] / W, b[3] / H);
  });
  uniforms = {
    colorMap: {value: color},
    greyMap: {value: CINEMA3D.grey ? tex(CINEMA3D.grey) : color},
    hasGrey: {value: CINEMA3D.grey ? 1 : 0},
    boxes: {value: boxes},
    reveal: {value: new Array(MAX).fill(0)},
    glow: {value: new Array(MAX).fill(0)},
    time: {value: 0},
    count: {value: items.length},
    feather: {value: 6 / W}
  };
  const geo = new THREE.SphereGeometry(500, 96, 48); geo.scale(-1, 1, 1);
  sphere = new THREE.Mesh(geo, new THREE.ShaderMaterial({
    uniforms,
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `
      uniform sampler2D colorMap, greyMap; uniform int hasGrey, count; uniform float feather;
      uniform vec4 boxes[${MAX}]; uniform float reveal[${MAX}], glow[${MAX}]; uniform float time;
      varying vec2 vUv;
      void main(){
        vec2 p = vec2(vUv.x, 1.0 - vUv.y);   /* image coordinates, 0,0 top left */
        vec3 col = texture2D(colorMap, vUv).rgb;
        vec3 outc = hasGrey == 1 ? texture2D(greyMap, vUv).rgb : col;
        for(int i = 0; i < ${MAX}; i++){
          if(i >= count) break;
          vec4 b = boxes[i];
          float m;
          if(hasGrey == 1){
            /* Photoshopped grey: a feathered box swaps back to color */
            vec2 lo = smoothstep(b.xy - feather, b.xy, p), hi = 1.0 - smoothstep(b.zw, b.zw + feather, p);
            m = lo.x * lo.y * hi.x * hi.y;
            outc = mix(outc, col, m * reveal[i]);
          } else {
            /* no grey image yet: grey a soft ellipse inside the box */
            vec2 c = (b.xy + b.zw) * 0.5, r = (b.zw - b.xy) * 0.5;
            m = 1.0 - smoothstep(0.7, 1.0, length((p - c) / r));
            float l = dot(col, vec3(0.299, 0.587, 0.114));
            vec3 clay = vec3(0.18 + l * 1.1);
            outc = mix(outc, clay, m * (1.0 - reveal[i]));
          }
          /* hover highlight: a pulsing warm ring and halo around the prop, and a little lift inside */
          if(glow[i] > 0.001){
            vec2 gc = (b.xy + b.zw) * 0.5, gr = (b.zw - b.xy) * 0.5 * 1.12;
            float d = length((p - gc) / gr);
            float pulse = 0.8 + 0.2 * sin(time * 4.0);
            float ring = exp(-pow((d - 1.0) / 0.05, 2.0));
            float halo = d > 1.0 ? exp(-pow((d - 1.0) / 0.22, 2.0)) * 0.35 : 0.0;
            float inside = 1.0 - smoothstep(0.85, 1.0, d);
            outc *= 1.0 + 0.12 * inside * glow[i];
            outc += vec3(1.0, 0.85, 0.55) * (ring + halo) * pulse * glow[i];
          }
        }
        gl_FragColor = vec4(outc, 1.0);
        #include <colorspace_fragment>
      }`
  }));
  scene.add(sphere);
  resize();
  new ResizeObserver(resize).observe(view);
  bindPointer();
  loop();
}
function resize(){
  if(!renderer) return;
  const w = view.clientWidth, h = view.clientHeight;
  renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
}
/* image pixel <-> view direction (matches SphereGeometry flipped on x) */
const dirOf = (l, t) => new THREE.Vector3(Math.cos(l) * Math.sin(t), Math.cos(t), Math.sin(l) * Math.sin(t));
function loop(){
  raf = 0;
  if(!visible) return;
  if(tween){
    const k = Math.min(1, (performance.now() - tween.t0) / tween.ms), e = k < .5 ? 2*k*k : 1 - Math.pow(-2*k + 2, 2) / 2;
    lon = tween.l0 + tween.dl * e; theta = tween.th0 + (tween.th1 - tween.th0) * e; fov = tween.f0 + (tween.f1 - tween.f0) * e;
    if(k === 1) tween = null;
  } else if(idle && !reduceMotion) lon += 0.0004;
  theta = Math.min(Math.PI - 0.15, Math.max(0.15, theta));
  camera.fov = fov; camera.updateProjectionMatrix();
  camera.lookAt(dirOf(lon, theta));
  items.forEach((it, i) => {
    const target = hover === i ? 1 : 0;
    reveal[i] += (target - reveal[i]) * (reduceMotion ? 1 : 0.12);
    uniforms.reveal.value[i] = reveal[i];
    glow[i] += ((hover === i ? 1 : 0) - glow[i]) * (reduceMotion ? 1 : 0.15);
    uniforms.glow.value[i] = glow[i];
  });
  uniforms.time.value = reduceMotion ? 0 : performance.now() / 1000;
  renderer.render(scene, camera);
  raf = requestAnimationFrame(loop);
}
function wake(){ if(visible && !raf) raf = requestAnimationFrame(loop); }
/* ---------- pointer: drag to look, hover to preview, click to open ---------- */
const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
function pick(cx, cy){
  const r = renderer.domElement.getBoundingClientRect();
  ndc.set((cx - r.left) / r.width * 2 - 1, -(cy - r.top) / r.height * 2 + 1);
  ray.setFromCamera(ndc, camera);
  const hit = ray.intersectObject(sphere)[0];
  if(!hit) return null;
  const px = hit.uv.x * W, py = (1 - hit.uv.y) * H;
  const i = items.findIndex(it => px >= it.box[0] && px <= it.box[2] && py >= it.box[1] && py <= it.box[3]);
  return i < 0 ? null : i;
}
function bindPointer(){
  const el = renderer.domElement;
  el.setAttribute("tabindex", "0");
  el.setAttribute("aria-label", "360 view of the main auditorium. Drag or use the arrow keys to look around. Press Enter to inspect the prop in the middle of the view.");
  let down = null;
  el.addEventListener("pointerdown", e => { down = {x: e.clientX, y: e.clientY, l: lon, t: theta, moved: false}; el.setPointerCapture(e.pointerId); idle = false; tween = null; });
  el.addEventListener("pointermove", e => {
    if(down){
      const dx = e.clientX - down.x, dy = e.clientY - down.y;
      if(Math.hypot(dx, dy) > 4) down.moved = true;
      const k = fov / view.clientHeight * Math.PI / 180;
      lon = down.l + dx * k; theta = down.t - dy * k;
      setHover(null);
    } else if(e.pointerType === "mouse"){
      setHover(pick(e.clientX, e.clientY), e);
    }
    wake();
  });
  const up = e => {
    if(!down) return;
    const tap = !down.moved; down = null;
    if(tap){ const i = pick(e.clientX, e.clientY); if(i != null) openViewer(i); }
  };
  el.addEventListener("pointerup", up);
  el.addEventListener("pointercancel", () => { down = null; });
  el.addEventListener("pointerleave", () => setHover(null));
  el.addEventListener("wheel", e => { e.preventDefault(); fov = Math.min(85, Math.max(30, fov + e.deltaY * 0.03)); idle = false; wake(); }, {passive: false});
  el.addEventListener("keydown", e => {
    const s = fov / 900;
    const moves = {ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1]};
    if(moves[e.key]){ e.preventDefault(); lon += moves[e.key][0] * s * 4; theta += moves[e.key][1] * s * 4; idle = false; tween = null; wake(); }
    if(e.key === "Enter" || e.key === " "){
      e.preventDefault();
      const r = el.getBoundingClientRect(), i = pick(r.left + r.width / 2, r.top + r.height / 2);
      if(i != null) openViewer(i);
    }
  });
}
function setHover(i, e){
  hover = i;
  renderer.domElement.style.cursor = i == null ? "" : "pointer";
  if(i == null){ tip.hidden = true; return; }
  tip.textContent = `${items[i].name}: click to view in 3D`;
  tip.hidden = false;
  const r = view.getBoundingClientRect();
  tip.style.left = (e.clientX - r.left) + "px"; tip.style.top = (e.clientY - r.top) + "px";
}

/* fullscreen: the real Fullscreen API where there is one, otherwise (iPhone) a fixed overlay */
const fsBtn = root.querySelector(".hunt-full");
const fsEl = () => document.fullscreenElement || document.webkitFullscreenElement;
const isFull = () => fsEl() === view || view.classList.contains("is-full");
function syncFull(){
  const on = isFull();
  fsBtn.setAttribute("aria-pressed", on);
  fsBtn.setAttribute("aria-label", on ? "Exit full screen" : "Full screen");
  document.documentElement.classList.toggle("hunt-locked", view.classList.contains("is-full"));
  if(renderer) requestAnimationFrame(resize);
}
fsBtn.addEventListener("click", () => {
  if(isFull()){
    if(fsEl()) (document.exitFullscreen || document.webkitExitFullscreen).call(document);
    else view.classList.remove("is-full");
  } else {
    const req = view.requestFullscreen || view.webkitRequestFullscreen;
    if(req) Promise.resolve(req.call(view)).catch(() => view.classList.add("is-full")).then(syncFull);
    else view.classList.add("is-full");
  }
  syncFull();
});
document.addEventListener("fullscreenchange", syncFull);
document.addEventListener("webkitfullscreenchange", syncFull);
document.addEventListener("keydown", e => { if(e.key === "Escape" && view.classList.contains("is-full") && !dlg.open){ view.classList.remove("is-full"); syncFull(); } });

/* start the panorama only when the Cinema tab scrolls it into view, and pause it when hidden */
new IntersectionObserver(([en]) => {
  visible = en.isIntersecting;
  if(visible && !started) start();
  wake();
}, {rootMargin: "200px"}).observe(view);

/* ---------- model viewer ---------- */
const dlg = document.getElementById("pbr");
const stage = dlg.querySelector(".pbr-stage");
const note = dlg.querySelector(".pbr-note");
const modes = dlg.querySelector(".pbr-modes");
let v = null;   /* viewer state, built on first open */

async function buildViewer(){
  const [{GLTFLoader}, {OrbitControls}, {RGBELoader}] = await Promise.all([
    import("three/addons/loaders/GLTFLoader.js"),
    import("three/addons/controls/OrbitControls.js"),
    import("three/addons/loaders/RGBELoader.js")
  ]);
  const r = new THREE.WebGLRenderer({antialias: true, alpha: true});
  r.setPixelRatio(Math.min(devicePixelRatio, 2));
  r.toneMapping = CINEMA3D.toneMapping === "linear" ? THREE.LinearToneMapping : THREE.NeutralToneMapping; r.toneMappingExposure = CINEMA3D.exposure;
  stage.prepend(r.domElement);
  const s = new THREE.Scene();
  const hdr = await new RGBELoader().loadAsync(CINEMA3D.hdri);
  hdr.mapping = THREE.EquirectangularReflectionMapping;
  s.environment = hdr;   /* three prefilters it for rough and smooth reflections */
  s.environmentRotation.y = CINEMA3D.envRotation * Math.PI / 180;
  const cam = new THREE.PerspectiveCamera(35, 1, 0.01, 1000);
  const ctl = new OrbitControls(cam, r.domElement);
  ctl.enableDamping = true; ctl.autoRotate = !reduceMotion; ctl.autoRotateSpeed = 1.2;
  ctl.addEventListener("start", () => { ctl.autoRotate = false; });
  const fit = () => { const w = stage.clientWidth, h = stage.clientHeight; r.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix(); };
  new ResizeObserver(fit).observe(stage);
  v = {r, s, cam, ctl, fit, loader: new GLTFLoader(), model: null, mats: [], cache: {}, raf: 0};
}
function viewLoop(){
  v.raf = requestAnimationFrame(viewLoop);
  v.ctl.update(); v.r.render(v.s, v.cam);
}

/* material views: show each PBR map on its own */
const rawTex = t => { if(!t) return null; const c = t.clone(); c.colorSpace = THREE.NoColorSpace; c.needsUpdate = true; return c; };
/* scale = the material's roughness/metallic factor, which glTF multiplies the map by */
const channelMat = (map, mask, fallback, scale = 1) => new THREE.ShaderMaterial({
  uniforms: {map: {value: map}, mask: {value: mask}, fallback: {value: fallback}, hasMap: {value: map ? 1 : 0}, scale: {value: scale}},
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: `uniform sampler2D map; uniform vec3 mask, fallback; uniform int hasMap; uniform float scale; varying vec2 vUv;
    void main(){ vec3 t = hasMap == 1 ? texture2D(map, vUv).rgb : fallback;
      vec3 c = (mask.x + mask.y + mask.z) > 2.5 ? t : vec3(dot(t, mask) * (hasMap == 1 ? scale : 1.0));
      gl_FragColor = vec4(c, 1.0); }`
});
const MODES = {
  textured: {label: "Textured", make: m => m},
  clay: {label: "Untextured", make: () => new THREE.MeshStandardMaterial({color: 0xb8b8b8, roughness: 0.85})},
  base: {label: "Base color", make: m => new THREE.MeshBasicMaterial({map: m.map, color: m.color})},
  normal: {label: "Normal", make: m => channelMat(rawTex(m.normalMap), new THREE.Vector3(1,1,1), new THREE.Vector3(.5,.5,1))},
  rough: {label: "Roughness", make: m => channelMat(rawTex(m.roughnessMap), new THREE.Vector3(0,1,0), new THREE.Vector3(0, m.roughness, 0), m.roughness)},
  metal: {label: "Metallic", make: m => channelMat(rawTex(m.metalnessMap), new THREE.Vector3(0,0,1), new THREE.Vector3(0, 0, m.metalness), m.metalness)}
};
modes.innerHTML = Object.entries(MODES).map(([k, m]) => `<button class="time" type="button" data-mode="${k}" aria-pressed="${k === "textured"}">${m.label}</button>`).join("");
modes.addEventListener("click", e => { const b = e.target.closest("button[data-mode]"); if(b) setMode(b.dataset.mode); });
function setMode(k){
  modes.querySelectorAll("button").forEach(b => b.setAttribute("aria-pressed", b.dataset.mode === k));
  if(!v || !v.model) return;
  v.mats.forEach(({mesh, orig, views}) => { views[k] = views[k] || MODES[k].make(orig); mesh.material = views[k]; });
}

function openViewer(i){ return showModel(items[i], ""); }
/* used by the Shop too: window.showModel3D({id, name, glb, kicker}) */
window.showModel3D = m => showModel(m, m.kicker || "");
async function showModel(it, kicker){
  dlg.dataset.item = it.id;   /* a slow load for an earlier click checks this and gives up */
  dlg.querySelector(".pbr-kicker").textContent = kicker;
  dlg.querySelector("h3").textContent = it.name;
  note.hidden = false; note.textContent = "Loading model…";
  modes.hidden = true;
  if(!dlg.open) dlg.showModal();
  if(!v) await buildViewer();
  v.fit(); setMode("textured");
  if(v.model){ v.s.remove(v.model); v.model = null; }
  if(!v.raf) viewLoop();
  try{
    const gltf = v.cache[it.glb] || (v.cache[it.glb] = await v.loader.loadAsync(it.glb));
    if(!dlg.open || dlg.dataset.item !== it.id) return;
    const m = gltf.scene;
    v.mats = [];
    m.traverse(o => { if(o.isMesh) v.mats.push({mesh: o, orig: o.userData.orig || (o.userData.orig = o.material), views: {}}); });
    v.mats.forEach(x => { x.mesh.material = x.orig; });
    /* frame the model */
    const box = new THREE.Box3().setFromObject(m), size = box.getSize(new THREE.Vector3()), c = box.getCenter(new THREE.Vector3());
    const d = Math.max(size.x, size.y, size.z) / (2 * Math.tan(v.cam.fov * Math.PI / 360)) * 1.6;
    v.ctl.target.copy(c); v.cam.position.copy(c).add(new THREE.Vector3(d * .6, d * .35, d * .75).normalize().multiplyScalar(d));
    v.cam.near = d / 100; v.cam.far = d * 100; v.cam.updateProjectionMatrix();
    v.ctl.autoRotate = !reduceMotion;
    v.s.add(m); v.model = m;
    /* only offer a map view when the model actually has that map */
    const has = {normal: "normalMap", rough: "roughnessMap", metal: "metalnessMap"};
    modes.querySelectorAll("button").forEach(b => { const key = has[b.dataset.mode]; b.hidden = !!key && !v.mats.some(x => x.orig[key]); });
    note.hidden = true; modes.hidden = false;
  }catch(err){
    if(dlg.dataset.item === it.id) note.textContent = "3D model coming soon.";
  }
}
dlg.addEventListener("close", () => { if(v && v.raf){ cancelAnimationFrame(v.raf); v.raf = 0; } });
dlg.querySelector(".pbr-close").addEventListener("click", () => dlg.close());
dlg.addEventListener("click", e => { if(e.target === dlg) dlg.close(); });   /* click the backdrop to close */

}
