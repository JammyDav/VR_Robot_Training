# TX2-60 Pendant Trainer — Scientific Solutions

A WebXR training simulation of a six-axis TX2-60-class arm moving SLAS-format microplates from a dispenser nest to a plate-reader tray. It is built for the Meta Quest 3 browser and also works on a desktop with keyboard and mouse.

> **Status: complete (all six stages).** The app covers the lab and robot; the SP2-style pendant with deadman, E-stop and beacon; Joint/Frame/Tool/Point jogging with damped least-squares IK; taught points; the program screen with its VAL3-style view; execution; plates and faults; the guided tutorial; the whiteboard challenges; and synthesised audio and haptics.

## Live build

**https://jammydav.github.io/VR_Robot_Training/** — open in the Quest 3 browser and press **Enter VR**.

The program board has a **Load example program** button (tap twice; it replaces your points and program). Alternatively, add `?demo` to preload correctly taught points (pSafe, pDispenser, pReader) and the reference transfer program, so you can try execution without teaching: **https://jammydav.github.io/VR_Robot_Training/?demo**. This replaces any saved points and program.

The example points and program earn **no challenge credit**. Challenges 5–7 need points you taught or re-taught yourself. Challenges 8–10 need a program you built yourself or edited.

Every push to `main` rebuilds and redeploys via GitHub Actions (`.github/workflows/deploy.yml`).

## Whole runs: plates 1 → 20

Two plate stackers sit on the bench behind the robot.
- **INPUT** (left) starts with plates 1–20, plate 1 on top.
- **OUTPUT** (right) receives finished plates in order, plate 1 at the bottom.

Each plate carries a number sticker. Its wells change colour as it progresses: neutral when empty, **teal** once filled at the dispenser, **green** once read.

**What happens to each plate:**
1. It is picked from the input stack.
2. It is placed in the dispenser nest.
3. **Dispense** slides it inside the dispenser, fills it, and slides it back out.
4. It goes onto the reader tray and is read.
5. It is placed on the output stack.

A whole run takes about **9.6 min at 100 %** (29 s per plate), or about 15 min at 50 %.

**On the program screen:**
- **Example: 20-plate run** loads the reference run (tap twice).
- **Load 20 plates** refills the input stack.
- **Empty stacks** clears everything.
- The status line and the pendant show **plate n of 20**.

**New program steps (palette):**

| Step | What it does |
|---|---|
| **Repeat for plates 1–N … End repeat** | Wraps the per-plate sequence. Select the Repeat card to cycle N between 1, 2, 5, 10 and 20. Steps inside are indented. A Repeat without a matching End repeat (or the reverse) refuses to run. |
| **Pick from stack** | Picks the **top** plate of the input stack (point `pStackIn`). |
| **Place on stack** | Places the held plate on **top** of the output stack (point `pStackOut`). |

**How the stack steps work:**
- They work out the current stack height themselves. You teach just **one point per stacker, at the bottom plate position**, and each level is one plate height (14.35 mm) above it.
- The arm approaches from above the stacker, then descends vertically.
- To teach `pStackIn` at the base, press **Empty stacks** first, teach, then **Load 20 plates**.
- The VAL3-style view shows this as real code would be written, for example:

  ```
  for nPlate = 1 to 20
    // Pick the top plate from the input stack
    nLevel = nStackIn - 1
    movej(appro(pStackIn, {0,0,-max(nLevel * 14.35 + 100, 70),0,0,0}), tGripper, mNomSpeed)
    movel(appro(pStackIn, {0,0,-nLevel * 14.35,0,0,0}), tGripper, mSlow)
    ...
  endFor
  ```

**Faults:**
- An empty input stack.
- A full output stack.
- A plate misplaced on a stack (more than 3 mm or 3° off).

**Unattended whole runs:** open **https://jammydav.github.io/VR_Robot_Training/?demo=run** (optional `&speed=` from 5 to 100). It runs plates 1→20 with no enabling device, refills the input stack, and runs again indefinitely. It recovers from faults on its own. ABORT or E-STOP stop it.

## Demo loop (unattended)

**https://jammydav.github.io/VR_Robot_Training/?demo=loop** runs the plate transfer continuously:
1. Dispense a plate.
2. Move it from the dispenser to the reader tray.
3. Retract the tray and read the plate.
4. Extend the tray.
5. Bring the plate back to the dispenser nest.
6. Repeat.

The gripper opens and closes at both instruments, and the reader tray opens and closes every cycle.

- **No enabling device needed.** The loop runs the built-in, known-good program in **Local** mode, and the program is treated as validated. This is a demo-only exception to the training rule that a program must first pass a Manual test run.
- **Speed.** The default is 50 %. Add `&speed=100` (any value from 5 to 100) to change it, e.g. `?demo=loop&speed=100`. SPEED − and SPEED + on the pendant also work while it runs.
- **Self-recovering.** If a fault ever occurs, the loop resets the cell after 1.5 s and starts again.
- **Stopping.** Press **ABORT** (on the pendant or the screen), or the **E-STOP**, to end the loop. To leave demo mode, load the address without `?demo=loop`.
- **On desktop** the camera orbits the cell slowly. The tutorial callout is hidden in this mode, though your own tutorial setting is kept.
- **No credit.** The demo uses the example points and program, so it never ticks whiteboard challenges.
- **Saved work.** Like `?demo`, it replaces your saved points and program on that device.

## Setup

Requires Node 20+ (developed on Node 24).

```bash
npm install
```

| Command | What it does |
|---|---|
| `npm run dev` | HTTPS dev server on the LAN (port 5173), for the headset |
| `npm run dev:desktop` | Plain-HTTP dev server on localhost (port 5174), for desktop testing |
| `npm run build` | Typecheck, then build to `dist/` |
| `npm test` | Unit tests (kinematics, codegen and so on, from Stage 2) |

### Opening it on the Quest 3 over the LAN

1. Run `npm run dev`. Vite prints a `Network:` URL, for example `https://192.168.1.50:5173/`.
2. The PC and the headset must be on the same network. On Windows, allow Node.js through the firewall for **Private** networks when prompted.
3. In the Quest browser, open that URL. The certificate is self-signed, so tap **Advanced → Proceed** once.
4. Press **Enter VR**.

### Alternative: ADB reverse over USB (no certificate warning)

`localhost` counts as a secure context, so WebXR works over plain HTTP when the headset reaches the PC through USB port forwarding.

1. Enable developer mode on the headset and connect it by USB. Accept the debugging prompt.
2. Run these commands:
   ```bash
   npm run dev:desktop
   adb reverse tcp:5174 tcp:5174
   ```
3. In the Quest browser, open `http://localhost:5174/`.

### Measuring performance on the headset

- Press **P** on desktop, or add `?perf` to the URL, to toggle the readout: fps, worst frame time, **CPU time** per frame (simulation plus render submission), draw calls and triangles. If CPU time is well under the frame budget (11 ms at 90 fps) while fps is low, the GPU is the limit. In VR the same line shows just below your view.
- For authoritative numbers, use Meta's **OVR Metrics Tool** overlay (fps, GPU and CPU levels).
- Targets: 72 fps minimum, 90 preferred, and under about 150 draw calls in the main view.

## Controls

Every input path runs through the same pendant logic (`src/input/PendantLogic.ts`), so the keyboard behaves exactly like the controllers. **All motion requires the enabling device**, held in its middle position. Releasing it stops the arm. Squeezing it fully is a panic stop that stays latched until you let go completely.

### The pendant panel

- **In VR** the panel lies flat on your left controller, to its right. Add `?tilt=20` (degrees) to the URL to tip it up toward you; the value is remembered on that headset (`?tilt=0` resets). Press its keys with the right-hand ray and the trigger.
- **On desktop** it is docked bottom-left. Click its keys with the mouse.

It shows:
- the working mode, jog mode and speed
- the state of the enabling device
- joint values with range bars, and the TCP pose (X Y Z mm, Rx Ry Rz °)
- the selected point
- a context strip with hints, warnings and E-stop instructions

| Key | Action |
|---|---|
| MODE | Cycle working mode: Manual → Manual test → Local. Leaving Manual stops any jog. |
| JOG | Cycle jog mode (same as left X) |
| ROTATE | Translate / rotate in Frame and Tool (same as a B tap) |
| CLOSE GRIP / OPEN GRIP | Toggle the gripper (Manual only) |
| SPEED − / SPEED + | Speed override step |
| TCP | Show or hide the TCP triad |
| MAP | Show or hide the controller map for the current jog mode |
| **E-STOP** | Emergency stop (latching) |
| RESET | Clear the E-stop. Works only with the enabling device released. |

### Controllers and keyboard

| Function | Quest Touch Plus | Desktop |
|---|---|---|
| Enabling device (deadman) | Left grip, half squeeze | Hold **Space** (Shift+Space = panic squeeze) |
| Cycle jog mode: Joint → Frame → Tool → Point | Left **X** | **Tab** |
| Speed override (1/5/10/25/50/75/100 %) | Hold left **Y** + right stick up/down | Hold **Q** + **↑ / ↓** |
| Joint: select axis | Left stick up/down | **W / S** |
| Joint: Move− / Move+ | Right stick left/right | **← / →** |
| Frame/Tool: X / Y | Left stick up-down / left-right | **W/S** / **A/D** |
| Frame/Tool: Z | Right stick up/down | **↑ / ↓** |
| Frame/Tool: translate ↔ rotate (Rx Ry / Rz) | Right **B** tap | **B** tap |
| Emergency stop | Hold right **B** for 1 s, or the panel E-STOP | Hold **B** for 1 s, **Esc**, or click E-STOP |
| Reset E-stop | Panel **RESET** (enabling device released) | Click RESET, or **R** |
| Select / press | Right trigger with the ray | Mouse click |
| Gripper open / close (Manual) | Point the ray at the gripper (it glows) + trigger | Click the gripper, the panel key, or **G** |
| Record point (Joint/Frame/Tool) | Right **A** | **Enter**, or *Record point* on the board |
| Point mode: choose point / move to it | Left stick up/down · hold right **A** with the enabling device | **W/S** · hold **Enter** with Space |
| Tutorial on / off | Whiteboard buttons | Whiteboard buttons or **H** |

The Frame axes are the robot base frame. **+X** points away from you, **+Y** to your left, and **+Z** up. The Tool axes follow the gripper, with **+Z** along the approach direction.

Two departures from the brief:
- The Y button and the left thumbstick both sit under the left thumb, so the speed modifier pairs with the **right** stick.
- The gripper is toggled by pointing the ray at it and pulling the trigger, as agreed. The trigger never toggles the gripper when the ray is pointing elsewhere.

Beacon: **amber** = Manual or Manual test, **green** = Local, **red** (flashing) = E-stop or fault.

### Guided tutorial

On first run, a step-by-step tutorial appears. Each callout has a leader line and a pulsing marker on the control it describes. In VR the marker sits on the real controller button; on desktop it sits on the panel element. Each step advances only when you actually do the action; there is no timer. Every callout also has a Skip button. Progress is saved in `localStorage`, and the whiteboard has **Tutorial: ON/OFF** and **Restart tutorial** buttons.

Steps:
1. Enabling device
2. Jog mode
3. Jog an axis
4. Speed override
5. Gripper
6. Record a point
7. Move to a point
8. Build a program
9. Run it in Manual test
10. E-stop and reset

## Teaching and programming

### Taught points

Each point stores the six joint values and the derived TCP pose (X Y Z in mm, Rx Ry Rz in °) in the robot base ("world") frame, with tool `tGripper`.

- **Recording.** New points get automatic names: `p01`, `p02` and so on.
- **Board actions.** On the program board you can:
  - **Rename** a point to one of the suggested names: `pSafe`, `pHome`, `pApproDispenser`, `pDispenser`, `pApproReader`, `pReader`. If another point already has the name you pick, that point gets a fresh `pNN` name.
  - **Re-teach** a point: overwrite it with the current pose.
  - **Delete** a point.
- **Markers.** In Manual mode, small markers show where each taught point is in the cell. The selected one is green.
- **Saving.** Points and the program save to `localStorage` automatically. **Export** downloads both as JSON. **Import** loads a file on desktop.

### Program board

The program board is shown on a large display on a rolling stand to your right at the operator position, angled toward you about 1 m away. (It was on the far wall at first; that was too far to read.) Every board control is ray- and mouse-clickable.

- **Sequence.** The program is a list of step cards: MoveJ to point, MoveL to point, Approach point by offset (as a MoveJ or MoveL), Gripper open, Gripper close, Wait, Dispense plate, Reader tray extend, Reader tray retract, and Wait for read.
- **Editing a step.** Select a card to edit it:
  - choose its point from a list of taught points
  - cycle the approach offset (50/100/150/200 mm) or the wait time
  - switch the approach between MoveJ and MoveL
  - switch the speed between `mNomSpeed` and `mSlow`
  - move the card up or down, or delete it
- **Adding steps.** The palette adds a step after the selected card, or at the end if none is selected.
- **VAL3-style view.** The right-hand column shows the same program as VAL3-flavoured code, for example `movej(appro(pDispenser, trAppro), tGripper, mNomSpeed)`, `movel`, `waitEndMove()`, `close(tGripper)` and `delay`. The step that is running is highlighted. The code is **generated from the sequence and never parsed**, and the footer says plainly that it is not real VAL3.

### Running a program

- **Controls.** RUN, PAUSE, STEP (one step, then pause) and ABORT are on the board. In Manual test and Local they are also on the pendant: the ROTATE, GRIP, TCP and MAP keys become RUN, PAUSE, STEP and ABORT.
- **Manual test.** The enabling device must be held. Releasing it holds the arm smoothly, and pressing it again resumes. The TCP is capped at 250 mm/s. A complete run with no faults **validates** the program.
- **Local.**
  - A validated program runs at full programmed speed **without** the enabling device.
  - An unvalidated program still needs the enabling device held.
  - Any edit to the program, or to a point it uses, clears validation.
- **Speed descriptors.** `mNomSpeed` is 60 % of each joint's maximum speed, or 500 mm/s for linear moves. `mSlow` is 15 %, or 100 mm/s. Both are scaled by the speed override.

### Plates and faults

**Plates and instruments**
- Plates use the ANSI/SLAS footprint (127.76 × 85.48 × 14.35 mm), with a chamfered A1 corner and 96 wells. The board's **Plate** button cycles between clear, white and black.
- **Dispense plate** presents a plate on the dispenser nest after about 2.7 s.
- The reader tray accepts a plate only when it is extended. Retracting it with a plate on board starts a 4 s read; the status LED pulses, then turns green.
- **Reset cell** clears all plates and retracts the tray.

**Seat tolerance: ±3 mm and ±3°**
- A plate gripped and released within tolerance drops flush into the locators.
- Outside tolerance it comes to rest visibly misseated, and the cell faults.
- Releasing a plate away from any nest drops it to the surface below, and the cell faults.
- Closing the gripper on a plate that is out of tolerance faults ("misaligned plate"). Closing on nothing is fine.

**Collision**
- Each arm link and the gripper body is modelled as a capsule, the fingers as thin capsules, and the held plate by its corners.
- These are checked every step against the bench top, both instrument bodies, the dispenser stage, the reader tray and the guarding.

**Tray interlock**
- Retracting the tray while the gripper is inside the tray zone is refused, and the cell faults.

**Fault handling**
- A fault stops motion, turns the beacon red, and shows its text on the pendant and the board. The plate stays where it is.
- **RESET** clears the fault once the enabling device is released. After a collision you can then jog the arm clear.

**Program design note**
- A 180° J1 swing with the arm stretched out reaches past the back guarding, so a working transfer program folds through `pSafe` between the two nests.
- The canonical program used by the tests is in `tests/helpers.ts`.

## Whiteboard challenges

The whiteboard faces you from the operator position. On the left are the challenges; on the right, the tutorial when it is on. Each challenge ticks with a two-stroke marker animation and a short chime when its condition is detected from live state. Progress persists in `localStorage`. **Reset board** (lower right) needs a second tap to confirm.

| # | Challenge | How it is detected |
|---|---|---|
| 1 | Enable and jog J1 ≥ 30° each way | J1 travel in Joint jog with the enabling device held: ≥ 30° positive and ≥ 30° negative |
| 2 | Tool jog 100 mm straight down and back up | In Tool translate jog, the TCP drops ≥ 100 mm with ≤ 15 mm sideways drift, then returns to within 10 mm of the start height |
| 3 | Speed 10 % then 5 % | A speed-override change from 10 % to 5 % |
| 4 | Open and close the gripper | Both a closed and an open gripper event |
| 5 | Teach `pSafe` clear of both instruments | A `pSafe` the learner taught, with its TCP ≥ 100 mm from both instrument bodies and ≥ 150 mm above the bench |
| 6 | Teach `pDispenser` for a correct seat | Within ±3 mm / ±3° of the ideal grip pose for the dispenser nest (a 180° flip about the tool axis is allowed) |
| 7 | Teach `pReader` for a correct seat | The same check, for the extended reader tray |
| 8 | Program moves a plate dispenser → reader without a fault | A clean run in which a plate is gripped from the dispenser and released **seated** in the reader |
| 9 | Approach points: never descend from the side | As 8, and for every grip and release the last 30 mm into the nest stayed within 3 mm of vertical |
| 10 | Full cycle at 100 % in Local, no faults | As 8, run in Local at 100 % override, including the read |
| 11 | Trigger and reset an E-stop | An E-stop followed by a reset (the reset itself requires the enabling device released) |
| 12 | Export your program | A JSON export (Export on the program screen) |

All twelve can be completed in VR. Challenges 1–8 can also be completed with keyboard and mouse.

## Audio and haptics

All sound is synthesised with the Web Audio API; there are no audio files. Sources use equal-power positional panning.

| Sound | When |
|---|---|
| Servo whine | Pitch and level follow joint speed |
| Gripper click | Gripper opens or closes |
| Motor | Reader tray moving |
| Hum | Plate being read |
| Whir | Dispenser dispensing |
| Two-note chime | Challenge completed |
| Descending two-tone | Fault |
| Triple beep | E-stop |
| Faint tick | Panel press |

The default volume is **low**. Use the **Sound** button on the whiteboard, or **V** on desktop, to cycle off, low and medium. The setting is remembered.

Haptic pulses fire on:
- panel presses
- jog-mode and speed changes
- enabling
- gripper events
- joint limits
- faults and E-stop
- challenge completion

## Acceptance checklist

| Criterion | Status |
|---|---|
| Loads on the Quest 3 browser over HTTPS and enters VR from one button | ✅ Verified on headset (GitHub Pages and LAN) |
| ≥ 72 fps during a program run with both instruments animating | ✅ High 80s on the headset before Stage 6 (CPU 6–8 ms of 11 ms). ⏳ Re-check needed after the Stage 6 audio, whiteboard and material changes |
| Jogging in all four modes, deadman gating all motion | ✅ Unit tests and headset checks |
| IK slows and reports near singularities; no flips | ✅ Unit test drives through J5 = 0; checked on headset in Stage 3 |
| A correctly taught program seats the plate flush in each nest | ✅ Unit test (to within 1 nm); example program run on headset |
| All 12 challenges completable and persist across reload | ✅ Unit tests cover detection; progress saved in `localStorage`. ⏳ Headset run-through pending |
| Desktop fallback can complete challenges 1–8 | ✅ Keyboard and mouse use the same pendant logic, and the challenge tests drive the same controller |
| README covers setup, controller map, approximations and spec verification | ✅ This document |
| No Stäubli or vendor logos; "Scientific Solutions" is the only team name | ✅ Plain "TX2-60" nameplate only; generic instruments |

## Project layout

```
src/
  config/      robot spec, cell layout, plate dimensions, brand tokens
  core/        simulation state and logic (no scene objects): kinematics, motion, cell, program, safety, challenges
  input/       desktop camera; XR and desktop pendant adapters (Stage 3+)
  scene/       procedural lab, instruments, boards, lighting, static batcher
  ui/          SDF text, panel kit (instanced rects + batched text), pendant, controller map, tutorial
  xr/          WebXR session, rig and controllers
  fx/          synthesised audio, haptics
  debug/       performance readout
```

### Rendering approach

- All geometry is procedural, with no external models.
- Static furniture is composed as ordinary Three.js object trees. `StaticBatcher` then merges it into one mesh per material, which brings the whole lab to about 60 draw calls.
- Lighting is a hemisphere light, one shadowed directional key over the bench, a weak fill light and a prefiltered `RoomEnvironment` for reflections. The ceiling panels are emissive. There are no post-processing passes.
- Large matte surfaces (walls, ceiling, paper) use Lambert shading. The floor, metals, robot and instruments use the physically based material.
- Shadows use PCF filtering and re-render only while a caster moves, every other frame. Pendant and screen text updates at 20 Hz.
- Foveation is set to level 1.
- All text is SDF text via `troika-three-text`, batched per font for each panel.

## Credits and licences

- [three.js](https://threejs.org) (MIT) and [troika-three-text](https://github.com/protectwise/troika) (MIT).
- Fonts (SIL Open Font License, served via Fontsource):
  - Inter, standing in for Calibre
  - Space Mono
  - Kalam, for the whiteboard marker writing
- Calibre and Financier Display are licensed desktop fonts and are not bundled. If web-licensed copies become available, change the URLs in `src/config/brand.ts`.
- The instruments are generic, and no manufacturer logos appear anywhere. "TX2-60" appears only as a plain nameplate.

## Robot specification verification

Primary source: Stäubli, *TX2-60 Range* product data sheet, **V17, © 02/2026** (doc. D181.636.04), downloaded from staubli.com on 12 Oct 2026.

| Value | Used in the sim | Source | Status |
|---|---|---|---|
| Reach, axis 1 to axis 6 | 670 mm | Datasheet | ✅ Verified |
| Load capacity | 4.5 kg | Datasheet (a single figure, "load capacity") | ✅ Verified (see note 1) |
| Repeatability (ISO 9283) | ±0.02 mm | Datasheet | ✅ Verified |
| J1 range | ±180° | Datasheet | ✅ Verified |
| J2 range | ±127.5° | Datasheet | ✅ Verified |
| J3 range | **±142.5°** | Datasheet | ✅ Verified. The brief said ±152.5°, which is the TX2-60**L** value. |
| J4 range | ±270° | Datasheet | ✅ Verified |
| J5 range | **+132.5° / −121°** | Datasheet | ✅ Verified. The brief said +133.5° / −122.5°. |
| J6 range | ±270° | Datasheet (software-configurable to ±11 250°) | ✅ Verified |
| Max joint speeds J1–J6 | 435 / 410 / 540 / 995 / 1065 / 1445 °/s | Datasheet | ✅ Verified |
| Upper arm + forearm (J2→J5) | 290 + 310 = 600 mm | Datasheet: max reach axis 1–5 = 600 mm; axis 3–5 = 310 mm | ✅ Derived from datasheet |
| Flange (J5→J6 face) | 70 mm | 670 − 600 | ✅ Derived from datasheet |
| Base height (mount face → J2) | 375 mm | TX60-family dimension drawings | ⚠️ Not on the datasheet, not verified |
| Elbow lateral offset | 20 mm | TX60-family DH tables | ⚠️ Not on the datasheet, not verified |
| Zero position | All joints 0 = arm vertical | Stäubli convention | ⚠️ Convention, not on the datasheet |

1. Some resellers, and the French edition of an earlier datasheet, quote **3.5 kg nominal / 4.5 kg maximum**. V17 gives only "load capacity 4.5 kg", so the spec plate reads "Load capacity 4.5 kg" rather than "nominal payload".

### Known approximations

- The visual model is procedural. Its proportions follow the kinematic dimensions, but the casting shapes are approximate.
- Joint jog runs at 10 % of each joint's maximum speed at 100 % override. In Manual, every joint is also held to 25 % of its maximum speed, and the TCP's linear speed is capped at **250 mm/s** (`MANUAL_TCP_CAP_MMPS`).
- Frame and Tool jogging go up to 250 mm/s and 45 °/s at 100 % override.
- IK is damped least squares on the 6×6 geometric Jacobian. Angular rows are scaled by 0.25 m. Damping rises as the manipulability √det(JJᵀ) drops below 1.2×10⁻⁴, which is J5 at about 15°, and jog speed is reduced in proportion. Jogging through J5 = 0 slows the arm and does not flip J4 or J6; this is covered by the tests.
- MoveJ to a point interpolates to the point's taught joint values, so the arm keeps the configuration it was taught in. MoveL and Approach use the pose, solved by IK along the path. MoveL aborts with a fault if the straight line misses by more than 0.8 mm or 0.5°, or if a joint would exceed its maximum speed (a branch change near a singularity).
- Programs run strictly step by step: each motion completes before the next step starts. That matches the generated `waitEndMove()` calls; real VAL3 motion is asynchronous.
- Joints that reach a limit during Cartesian jogging are frozen out of the solve, so the TCP may leave the commanded line. The panel reports which joint is at its limit.
- The gripper is a generic parallel-jaw plate gripper. Its TCP sits 128 mm from the flange face, at the centre between the fingertips.
