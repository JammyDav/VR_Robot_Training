import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Text, BatchedText } from 'troika-three-text';
import { PLATE } from '../config/plate';
import { FONTS } from '../config/brand';
import type { Cell, Plate, PlateVariant } from '../core/cell/Cell';

// All plates in the cell drawn with instancing: one draw for the plate bodies,
// one for the wells (only on plates whose top is visible), one for the number
// stickers, one for their text. Keeps a 20-plate run cheap on Quest.

const MAX = 24;
const MAX_WELL_PLATES = 10;
const WELLS = PLATE.rows * PLATE.cols;

function outline(L: number, W: number, chamfer: number) {
  const s = new THREE.Shape();
  const x0 = -L / 2, x1 = L / 2, y0 = -W / 2, y1 = W / 2;
  s.moveTo(x0 + chamfer, y1); // A1 corner (−X, −Z) = shape (x0, y1)
  s.lineTo(x1, y1); s.lineTo(x1, y0); s.lineTo(x0, y0); s.lineTo(x0, y1 - chamfer);
  s.closePath();
  return s;
}
function slab(L: number, W: number, h: number, chamfer: number, y0: number) {
  const g = new THREE.ExtrudeGeometry(outline(L, W, chamfer), { depth: h, bevelEnabled: false });
  g.rotateX(-Math.PI / 2);
  g.translate(0, y0, 0);
  return g.toNonIndexed();
}

const bodyGeo = mergeGeometries([
  slab(PLATE.length, PLATE.width, PLATE.skirtHeight, PLATE.chamfer + 0.001, 0),
  slab(PLATE.length - 2 * PLATE.skirtInset, PLATE.width - 2 * PLATE.skirtInset, PLATE.height - PLATE.skirtHeight - 0.0004, PLATE.chamfer, PLATE.skirtHeight),
])!;
const wellGeo = new THREE.CylinderGeometry(PLATE.wellDiameter / 2, PLATE.wellDiameter / 2, 0.0006, 14);
const stickerGeo = new THREE.PlaneGeometry(0.03, 0.0085);

const BODY: Record<PlateVariant, THREE.MeshStandardMaterialParameters> = {
  clear: { color: 0xe4eef0, roughness: 0.12, transparent: true, opacity: 0.55, depthWrite: false },
  white: { color: 0xf4f4f1, roughness: 0.5 },
  black: { color: 0x24282a, roughness: 0.45 },
};
const WELL_EMPTY: Record<PlateVariant, number> = { clear: 0xa9bdc1, white: 0xd6d8d6, black: 0x0e1011 };
const WELL_FILLED = 0x5fb8a4; // reagent in the wells
const WELL_READ = 0x2f9e62; // read complete

// Well transforms within a plate (A1 back-left), precomputed once.
const wellOffsets: THREE.Matrix4[] = [];
for (let r = 0; r < PLATE.rows; r++) for (let c = 0; c < PLATE.cols; c++) {
  wellOffsets.push(new THREE.Matrix4().makeTranslation(
    -PLATE.length / 2 + PLATE.a1OffsetX + c * PLATE.wellPitch,
    PLATE.height + 0.0002,
    -PLATE.width / 2 + PLATE.a1OffsetY + r * PLATE.wellPitch,
  ));
}
// Sticker on the +Z long side (faces the operator), slightly off-centre.
const STICKER = new THREE.Matrix4().makeTranslation(0.025, PLATE.height * 0.52, PLATE.width / 2 + 0.0004);
const LABEL_LIFT = new THREE.Matrix4().makeTranslation(0, 0, 0.0003);

export class PlateField extends THREE.Group {
  private bodyMat = new THREE.MeshStandardMaterial();
  private bodies = new THREE.InstancedMesh(bodyGeo, this.bodyMat, MAX);
  private wells = new THREE.InstancedMesh(wellGeo, new THREE.MeshStandardMaterial({ roughness: 0.35 }), WELLS * MAX_WELL_PLATES);
  private stickers = new THREE.InstancedMesh(stickerGeo, new THREE.MeshBasicMaterial({ color: 0xffffff }), MAX);
  private labels = new BatchedText();
  private texts: Text[] = [];
  private variant: PlateVariant | null = null;
  private m = new THREE.Matrix4();
  private c = new THREE.Color();
  private hidden = new THREE.Matrix4().makeScale(0, 0, 0);

  constructor() {
    super();
    for (const im of [this.bodies, this.wells, this.stickers]) { im.frustumCulled = false; im.count = 0; }
    this.bodies.castShadow = true;
    this.bodies.receiveShadow = true;
    this.add(this.bodies, this.wells, this.stickers, this.labels);
    for (let i = 0; i < MAX; i++) {
      const t = new Text();
      t.font = FONTS.semibold;
      t.fontSize = 0.0062;
      t.color = 0x2a3033;
      t.anchorX = 'center';
      t.anchorY = 'middle';
      t.text = '';
      t.matrixAutoUpdate = false;
      this.labels.add(t);
      this.texts.push(t);
    }
    this.wells.setColorAt(0, this.c.setHex(0xffffff));
  }

  private setVariant(v: PlateVariant) {
    if (v === this.variant) return;
    this.variant = v;
    const spec = BODY[v];
    const b = this.bodyMat;
    b.color.setHex(spec.color as number);
    b.roughness = spec.roughness as number;
    b.transparent = !!spec.transparent;
    b.opacity = (spec.opacity as number) ?? 1;
    b.depthWrite = spec.depthWrite ?? true;
    b.needsUpdate = true;
    this.bodies.renderOrder = b.transparent ? 2 : 0;
  }

  update(cell: Cell) {
    this.setVariant(cell.variant);
    const plates = cell.plates.slice(0, MAX);
    // A stacked plate's top is hidden unless it is the top of its stack.
    const topOf = { in: cell.stackCount('in') - 1, out: cell.stackCount('out') - 1 };
    const covered = (p: Plate) => p.owner === 'stack' && p.level < topOf[p.stack!];

    let wellPlates = 0;
    plates.forEach((p, i) => {
      this.bodies.setMatrixAt(i, p.pose);
      // Sticker + number.
      this.m.multiplyMatrices(p.pose, STICKER);
      this.stickers.setMatrixAt(i, p.num ? this.m : this.hidden);
      const t = this.texts[i];
      const label = p.num ? String(p.num).padStart(2, '0') : '';
      if (t.text !== label) { t.text = label; t.sync(); }
      t.matrix.multiplyMatrices(this.m, LABEL_LIFT);
      // Wells on visible tops only.
      if (!covered(p) && wellPlates < MAX_WELL_PLATES) {
        const col = p.fill === 'read' ? WELL_READ : p.fill === 'filled' ? WELL_FILLED : WELL_EMPTY[cell.variant];
        this.c.setHex(col);
        const base = wellPlates * WELLS;
        for (let w = 0; w < WELLS; w++) {
          this.m.multiplyMatrices(p.pose, wellOffsets[w]);
          this.wells.setMatrixAt(base + w, this.m);
          this.wells.setColorAt(base + w, this.c);
        }
        wellPlates++;
      }
    });
    for (let i = plates.length; i < MAX; i++) {
      const t = this.texts[i];
      if (t.text !== '') { t.text = ''; t.sync(); }
    }
    this.bodies.count = plates.length;
    this.stickers.count = plates.length;
    this.wells.count = wellPlates * WELLS;
    this.bodies.instanceMatrix.needsUpdate = true;
    this.stickers.instanceMatrix.needsUpdate = true;
    this.wells.instanceMatrix.needsUpdate = true;
    if (this.wells.instanceColor) this.wells.instanceColor.needsUpdate = true;
  }
}
