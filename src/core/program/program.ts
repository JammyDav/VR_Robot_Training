import type { MdescName } from '../../config/motionSpec';
import { Emitter } from '../events';
import { STACKERS } from '../../config/cellLayout';

// The program is a list of steps. The visual sequence and the VAL3-flavoured
// code are both generated from it; nothing is ever parsed back from text.

export type Step =
  | { id: number; kind: 'movej'; point: string; speed: MdescName }
  | { id: number; kind: 'movel'; point: string; speed: MdescName }
  | { id: number; kind: 'appro'; point: string; offset: number; motion: 'J' | 'L'; speed: MdescName }
  | { id: number; kind: 'open' }
  | { id: number; kind: 'close' }
  | { id: number; kind: 'wait'; seconds: number }
  | { id: number; kind: 'dispense' }
  | { id: number; kind: 'trayOut' }
  | { id: number; kind: 'trayIn' }
  | { id: number; kind: 'waitRead' }
  | { id: number; kind: 'loop'; count: number }
  | { id: number; kind: 'endLoop' }
  | { id: number; kind: 'stackPick'; point: string; speed: MdescName }
  | { id: number; kind: 'stackPlace'; point: string; speed: MdescName };

export type StepKind = Step['kind'];

export const STEP_PALETTE: Array<{ kind: StepKind; label: string }> = [
  { kind: 'movej', label: 'MoveJ' },
  { kind: 'movel', label: 'MoveL' },
  { kind: 'appro', label: 'Approach' },
  { kind: 'open', label: 'Gripper open' },
  { kind: 'close', label: 'Gripper close' },
  { kind: 'wait', label: 'Wait' },
  { kind: 'dispense', label: 'Dispense plate' },
  { kind: 'trayOut', label: 'Tray extend' },
  { kind: 'trayIn', label: 'Tray retract' },
  { kind: 'waitRead', label: 'Wait for read' },
  { kind: 'loop', label: 'Repeat' },
  { kind: 'endLoop', label: 'End repeat' },
  { kind: 'stackPick', label: 'Pick from stack' },
  { kind: 'stackPlace', label: 'Place on stack' },
];

export const APPRO_OFFSETS = [50, 100, 150, 200] as const;
export const WAIT_SECONDS = [0.5, 1, 2, 5] as const;
export const LOOP_COUNTS = [1, 2, 5, 10, 20] as const;
/** Stack geometry the generated code refers to. */
export const STACK_PITCH_MM = 14.35;
/** Approach height over a stack, from its base: clears the tower top by 30 mm. */
export const STACK_CLEAR_MM = Math.round((STACKERS.postHeight + 0.03 - STACKERS.baseHeight) * 1000);

export interface ProgramEvents extends Record<string, unknown> {
  changed: Record<string, never>;
}

export const PROGRAM_TITLE = 'Plate transfer: dispenser → reader';

export class Program {
  readonly events = new Emitter<ProgramEvents>();
  steps: Step[] = [];
  /** True while the program is the unedited example. */
  fromExample = false;
  private nextId = 1;

  add(kind: StepKind, defaultPoint: string, at = this.steps.length): Step {
    const id = this.nextId++;
    let st: Step;
    switch (kind) {
      case 'movej': st = { id, kind, point: defaultPoint, speed: 'mNomSpeed' }; break;
      case 'movel': st = { id, kind, point: defaultPoint, speed: 'mSlow' }; break;
      case 'appro': st = { id, kind, point: defaultPoint, offset: 100, motion: 'J', speed: 'mNomSpeed' }; break;
      case 'wait': st = { id, kind, seconds: 1 }; break;
      case 'loop': st = { id, kind, count: 20 }; break;
      case 'stackPick': st = { id, kind, point: 'pStackIn', speed: 'mSlow' }; break;
      case 'stackPlace': st = { id, kind, point: 'pStackOut', speed: 'mSlow' }; break;
      default: st = { id, kind } as Step;
    }
    this.steps.splice(at, 0, st);
    this.changed();
    return st;
  }

  remove(id: number) { this.steps = this.steps.filter((s) => s.id !== id); this.changed(); }

  move(id: number, dir: -1 | 1) {
    const i = this.steps.findIndex((s) => s.id === id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= this.steps.length) return;
    [this.steps[i], this.steps[j]] = [this.steps[j], this.steps[i]];
    this.changed();
  }

  update(id: number, patch: Partial<Step>) {
    const st = this.steps.find((s) => s.id === id);
    if (!st) return;
    Object.assign(st, patch);
    this.changed();
  }

  clear() { this.steps = []; this.changed(); }

  load(steps: Step[]) {
    this.steps = steps.map((s) => ({ ...s, id: this.nextId++ }));
    this.changed();
  }

  /** Repeat / End repeat must pair up. Returns an error message, or null. */
  structureError(): string | null {
    let depth = 0;
    for (const s of this.steps) {
      if (s.kind === 'loop') depth++;
      if (s.kind === 'endLoop' && --depth < 0) return 'An End repeat has no matching Repeat above it.';
    }
    return depth > 0 ? 'A Repeat has no matching End repeat below it.' : null;
  }

  /** Points referenced by the program. */
  pointsUsed(): string[] {
    const set = new Set<string>();
    for (const s of this.steps) if ('point' in s && s.point) set.add(s.point);
    return [...set];
  }

  /** Plain JSON for export / storage (ids stripped). */
  toJSON() { return this.steps.map(({ id: _id, ...rest }) => rest); }

  private changed() {
    if (!this.loadingExample) this.fromExample = false;
    this.events.emit('changed', {});
  }
  /** Set by the example loader so its own edits don't clear `fromExample`. */
  loadingExample = false;
}

// --- Labels and VAL3-flavoured code generation ----------------------------------

export function stepLabel(s: Step): string {
  switch (s.kind) {
    case 'movej': return `MoveJ to ${s.point || '—'}`;
    case 'movel': return `MoveL to ${s.point || '—'}`;
    case 'appro': return `Approach ${s.point || '—'} by ${s.offset} mm (${s.motion === 'J' ? 'MoveJ' : 'MoveL'})`;
    case 'open': return 'Gripper open';
    case 'close': return 'Gripper close';
    case 'wait': return `Wait ${s.seconds} s`;
    case 'dispense': return 'Dispense plate';
    case 'trayOut': return 'Reader tray extend';
    case 'trayIn': return 'Reader tray retract';
    case 'waitRead': return 'Wait for read';
    case 'loop': return `Repeat for plates 1–${s.count}`;
    case 'endLoop': return 'End repeat';
    case 'stackPick': return `Pick top plate from input stack (${s.point || '—'})`;
    case 'stackPlace': return `Place plate on output stack (${s.point || '—'})`;
  }
}

/** Nesting depth of each step (for indenting cards and code). */
export function stepDepths(steps: Step[]): number[] {
  let d = 0;
  return steps.map((s) => {
    if (s.kind === 'endLoop') d = Math.max(0, d - 1);
    const here = d;
    if (s.kind === 'loop') d++;
    return here;
  });
}

const trsfName = (offset: number) => (offset === 100 ? 'trAppro' : `{0,0,-${offset},0,0,0}`);

/**
 * VAL3-flavoured listing. Returns lines plus, for each step, the line index it
 * maps to (for highlighting while the program runs).
 */
export function generateVal3(steps: Step[]): { lines: string[]; stepLine: number[] } {
  const lines: string[] = ['begin', `  // ${PROGRAM_TITLE}`];
  const stepLine: number[] = [];
  const pt = (n: string) => n || 'pUndefined';
  const depths = stepDepths(steps);
  const loopVar = (d: number) => (d === 0 ? 'nPlate' : `nPlate${d + 1}`);
  const lvl = (v: string) => `${v} * ${STACK_PITCH_MM}`;
  steps.forEach((s, i) => {
    const ind = '  '.repeat(depths[i] + 1);
    const at = () => stepLine.push(lines.length);
    switch (s.kind) {
      case 'movej': at(); lines.push(`${ind}movej(${pt(s.point)}, tGripper, ${s.speed})`); break;
      case 'movel': at(); lines.push(`${ind}movel(${pt(s.point)}, tGripper, ${s.speed})`); break;
      case 'appro':
        at();
        lines.push(`${ind}move${s.motion === 'J' ? 'j' : 'l'}(appro(${pt(s.point)}, ${trsfName(s.offset)}), tGripper, ${s.speed})`);
        break;
      case 'open':
      case 'close':
        lines.push(`${ind}waitEndMove()`);
        at(); lines.push(`${ind}${s.kind}(tGripper)`);
        break;
      case 'wait':
        lines.push(`${ind}waitEndMove()`);
        at(); lines.push(`${ind}delay(${s.seconds})`);
        break;
      case 'dispense': at(); lines.push(`${ind}call dispensePlate()`); break;
      case 'trayOut':
        lines.push(`${ind}waitEndMove()`);
        at(); lines.push(`${ind}dioTrayExtend = true`);
        break;
      case 'trayIn':
        lines.push(`${ind}waitEndMove()`);
        at(); lines.push(`${ind}dioTrayExtend = false`);
        break;
      case 'waitRead': at(); lines.push(`${ind}wait(dioReadDone == true)`); break;
      case 'loop': at(); lines.push(`${ind}for ${loopVar(depths[i])} = 1 to ${s.count}`); break;
      case 'endLoop': at(); lines.push(`${ind}endFor`); break;
      case 'stackPick': {
        const P = pt(s.point);
        lines.push(`${ind}// Pick the top plate from the input stack`);
        at(); lines.push(`${ind}nLevel = nStackIn - 1`);
        lines.push(`${ind}movej(appro(${P}, {0,0,-max(${lvl('nLevel')} + 100, ${STACK_CLEAR_MM}),0,0,0}), tGripper, mNomSpeed)`);
        lines.push(`${ind}movel(appro(${P}, {0,0,-${lvl('nLevel')},0,0,0}), tGripper, ${s.speed})`);
        lines.push(`${ind}waitEndMove()`);
        lines.push(`${ind}close(tGripper)`);
        lines.push(`${ind}movel(appro(${P}, {0,0,-max(${lvl('nLevel')} + 100, ${STACK_CLEAR_MM}),0,0,0}), tGripper, ${s.speed})`);
        lines.push(`${ind}nStackIn = nStackIn - 1`);
        break;
      }
      case 'stackPlace': {
        const P = pt(s.point);
        lines.push(`${ind}// Place the plate on top of the output stack`);
        at(); lines.push(`${ind}nLevel = nStackOut`);
        lines.push(`${ind}movej(appro(${P}, {0,0,-max(${lvl('nLevel')} + 100, ${STACK_CLEAR_MM}),0,0,0}), tGripper, mNomSpeed)`);
        lines.push(`${ind}movel(appro(${P}, {0,0,-${lvl('nLevel')},0,0,0}), tGripper, ${s.speed})`);
        lines.push(`${ind}waitEndMove()`);
        lines.push(`${ind}open(tGripper)`);
        lines.push(`${ind}movel(appro(${P}, {0,0,-max(${lvl('nLevel')} + 100, ${STACK_CLEAR_MM}),0,0,0}), tGripper, ${s.speed})`);
        lines.push(`${ind}nStackOut = nStackOut + 1`);
        break;
      }
    }
  });
  lines.push('end');
  return { lines, stepLine };
}
