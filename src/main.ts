import '@fontsource/inter/400.css';
import '@fontsource/inter/600.css';
import '@fontsource/space-mono/400.css';
import * as THREE from 'three';
import { createMaterials } from './scene/materials';
import { StaticBatcher } from './scene/StaticBatcher';
import { buildLab, updateClock } from './scene/lab';
import { buildDispenser, buildReader, buildBeacon, setBeacon, buildStackers } from './scene/instruments';
import { buildBoards } from './scene/boards';
import { setupLighting } from './scene/lighting';
import { buildRobot } from './scene/robotRig';
import { Controller } from './core/Controller';
import { setupXR } from './xr/xrSession';
import { setupDesktopCamera } from './input/desktopCamera';
import { PendantLogic } from './input/PendantLogic';
import { emptyInput } from './input/PendantInput';
import { readXRInput, xrControllersReady } from './input/xrInput';
import { DesktopInput } from './input/desktopInput';
import { createHud } from './ui/hud';
import { createCellView } from './scene/cellView';
import { bindPersistence, exportCell, importCell } from './core/persistence';
import { loadDemo, DemoLoop, DemoRun, loadRunExample } from './core/cell/demo';
import { Challenges } from './core/challenges';
import { CellAudio } from './fx/audio';
import { MAX_SPEED_RAD } from './config/robotSpec';
import { PerfHud } from './debug/perfHud';

const container = document.getElementById('app')!;
const vrButton = document.getElementById('enter-vr') as HTMLButtonElement;

const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap; // PCFSoft costs too much on Quest
// Shadows re-render only when something that casts them has moved (see loop).
renderer.shadowMap.autoUpdate = false;
renderer.shadowMap.needsUpdate = true;
container.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.03, 30);
scene.add(camera);

setupLighting(scene, renderer);

// --- Build the lab: compose as Object3D trees, then flatten statics. -------
const M = createMaterials();
const staging = new THREE.Group();
scene.add(staging);
const lab = buildLab(staging, M);
const dispenser = buildDispenser(staging, M);
const reader = buildReader(staging, M);
const beacon = buildBeacon(staging, M);
buildStackers(staging, M);
const boards = buildBoards(staging, M);

const batcher = new StaticBatcher();
batcher.absorb(staging);
const staticRoot = new THREE.Group();
staticRoot.name = 'static';
scene.add(staticRoot);
batcher.build(staticRoot);

// --- Robot: core state + visual rig -----------------------------------------
const ctl = new Controller();
const robot = ctl.robot;
const rig = buildRobot(scene);
rig.triad.visible = false;

// --- Views and input ---------------------------------------------------------
const desktop = setupDesktopCamera(camera, renderer.domElement);
const xr = setupXR(renderer, scene, camera, vrButton);
const perf = new PerfHud(document.getElementById('perf')!, camera);
bindPersistence(ctl);
// ?demo: preload correctly taught points and the reference transfer program.
const params = new URLSearchParams(location.search);
let demoLoop: DemoLoop | DemoRun | null = null;
const demoSpeed = () => { const pct = Number(params.get('speed') ?? 50); return Math.min(1, Math.max(0.05, (Number.isFinite(pct) ? pct : 50) / 100)); };
if (params.get('demo') === 'loop') demoLoop = new DemoLoop(ctl, demoSpeed()); // ?demo=loop[&speed=50]: one plate back and forth
else if (params.get('demo') === 'run') demoLoop = new DemoRun(ctl, demoSpeed()); // ?demo=run[&speed=50]: plates 1→20, repeated
else if (params.has('demo')) loadDemo(ctl);
const logic = new PendantLogic(ctl, {
  recordPoint: () => ctl.recordPoint(),
  moveToPoint: (held) => ctl.moveToPoint(held),
});
const cellView = createCellView(scene, ctl, dispenser, reader);
const challenges = new Challenges(ctl);
const audio = new CellAudio();
renderer.xr.addEventListener('sessionstart', () => audio.ensure());
const desktopInput = new DesktopInput();
const input = emptyInput();
const hud = createHud({
  ctl, logic, xr, rig, boards, scene, camera, dom: renderer.domElement,
  board: { exportCell: () => exportCell(ctl), importCell: () => { void importCell(ctl); }, loadExample: (k) => (k === 'run' ? loadRunExample(ctl) : loadDemo(ctl)) },
  challenges, audio,
});

if (demoLoop) {
  // Unattended: no tutorial callout (not saved, so the learner's setting is kept),
  // and on desktop a slow orbit around the cell.
  hud.tutorial.enabled = false;
  desktop.go('overview');
  desktop.controls.object.position.set(-1.9, 1.95, 1.7); // start from the left, clear of the program screen
  desktop.controls.autoRotate = true;
  desktop.controls.autoRotateSpeed = 0.35;
  desktop.controls.target.set(0, 1.0, -0.3);
}

// Desktop shortcuts for panel keys (the same actions are on the pendant panel).
window.addEventListener('keydown', (e) => {
  if (e.repeat || e.target instanceof HTMLInputElement) return;
  if (e.code === 'Escape') ctl.triggerEstop();
  else if (e.code === 'KeyR') ctl.reset();
  else if (e.code === 'KeyM') ctl.cycleMode();
  else if (e.code === 'KeyT') rig.triad.visible = !rig.triad.visible;
  else if (e.code === 'KeyG') ctl.toggleGripper();
  else if (e.code === 'KeyH') hud.toggleTutorial();
  else if (e.code === 'KeyV') audio.cycleVolume();
});

// Resize when the window size changes (checked per frame: a tab opened in the
// background reports 0×0 at load and may not fire a resize event later).
let sizeW = 0, sizeH = 0;
function syncSize() {
  const w = window.innerWidth, h = window.innerHeight;
  if ((w === sizeW && h === sizeH) || w === 0 || h === 0 || renderer.xr.isPresenting) return;
  sizeW = w; sizeH = h;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h);
}
syncSize();

// --- Shadow invalidation ---------------------------------------------------------
// Casters that move: the arm, the gripper jaws and the reader tray.
const shadowWatch = (() => {
  const last = new Float64Array(8).fill(NaN);
  return {
    changed() {
      const v = [...robot.q, robot.gripper.halfGap, reader.tray.position.x];
      let dirty = false;
      for (let i = 0; i < v.length; i++) if (Math.abs(v[i] - last[i]) > 1e-6 || Number.isNaN(last[i])) { dirty = true; last[i] = v[i]; }
      return dirty;
    },
  };
})();

// --- Audio sources -----------------------------------------------------------------
const audioPos = {
  robot: new THREE.Vector3(0, 1.3, -0.3),
  reader: new THREE.Vector3().setFromMatrixPosition(reader.root.matrixWorld),
  dispenser: new THREE.Vector3().setFromMatrixPosition(dispenser.root.matrixWorld),
};
function jointSpeedFraction() {
  let m = 0;
  for (let i = 0; i < 6; i++) m = Math.max(m, Math.abs(robot.qd[i]) / MAX_SPEED_RAD[i]);
  return m * 3; // jog speeds are ~10–25 % of max; scale so they are audible
}

// --- Loop ------------------------------------------------------------------
// Frame time from performance.now(): rAF and XR frame timestamps use different
// clocks on some browsers, so they are not mixed. Clamped against stalls.
let last = performance.now();
let elapsed = 0;
const loopStats = { frames: 0 };
let shadowPending = false;

// Exposed for debugging in the browser console.
Object.assign(window as object, {
  __sim: { scene, renderer, camera, desktop, dispenser, reader, xr, ctl, robot, rig, logic, desktopInput, hud, challenges, audio, loopStats, elapsed: () => elapsed },
});

renderer.setAnimationLoop(() => {
  const now = performance.now();
  const cpuStart = now;
  const dt = Math.min(Math.max((now - last) / 1000, 0), 0.1);
  last = now;
  elapsed += dt;
  loopStats.frames++;
  syncSize();

  // One input path per frame, both into the same pendant logic and controller.
  if (xrControllersReady(xr)) readXRInput(xr, input);
  else desktopInput.read(input);
  logic.update(dt, input);
  ctl.update(dt);
  rig.update(robot.q, robot.gripper.halfGap);
  cellView.update(dt, camera);
  challenges.update(dt);
  demoLoop?.update(dt);
  audio.update({
    camera: xr.isPresenting() ? renderer.xr.getCamera() : camera,
    robotPos: audioPos.robot, jointSpeed: jointSpeedFraction(),
    readerPos: audioPos.reader, trayMoving: ctl.cell.trayState === 'moving', reading: ctl.cell.reader.state === 'reading',
    dispenserPos: audioPos.dispenser, dispensing: ctl.cell.dispenser.state !== 'idle',
  });
  // Moving casters: refresh the shadow map every other frame (~45 Hz), plus once when motion stops.
  if (shadowWatch.changed()) { shadowPending = true; if (loopStats.frames % 2 === 0) { renderer.shadowMap.needsUpdate = true; shadowPending = false; } }
  else if (shadowPending) { renderer.shadowMap.needsUpdate = true; shadowPending = false; }

  if (!xr.isPresenting()) desktop.controls.update();
  updateClock(lab.clock);
  setBeacon(beacon, ctl.beacon, elapsed);
  dispenser.led.material.emissiveIntensity = 1.2;
  reader.led.material.emissiveIntensity = 1.2;
  hud.update(dt, input.rTrigger);

  renderer.render(scene, camera);
  perf.sample(dt, renderer.info, xr.isPresenting(), performance.now() - cpuStart);
});

const loading = document.getElementById('loading')!;
requestAnimationFrame(() => {
  loading.style.opacity = '0';
  setTimeout(() => loading.remove(), 450);
});
