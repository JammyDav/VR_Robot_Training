import { Matrix4 } from 'three';
import { type Step, STACK_PITCH_MM, STACK_CLEAR_MM } from './program';
import type { TaughtPoint } from './points';
import { poseMatrix } from './points';
import { MoveJ, MoveL, type Move } from '../motion/moves';
import { solvePose } from '../kinematics/ikDls';
import { Emitter } from '../events';

export type RunState = 'idle' | 'running' | 'paused' | 'done' | 'aborted' | 'faulted';

/** What the runner needs from the controller. Keeps it testable and free of scene code. */
export interface RunnerHost {
  q(): Float64Array;
  point(name: string): TaughtPoint | null;
  startMove(m: Move): void;
  moveActive(): boolean;
  gripperOpen(): void;
  gripperClose(): void;
  gripperMoving(): boolean;
  dispense(): boolean;
  dispenserReady(): boolean;
  trayOut(): void;
  trayIn(): boolean;
  trayState(): 'in' | 'out' | 'moving';
  readerState(): 'idle' | 'reading' | 'done';
  /** Plates currently in a stacker. */
  stackCount(which: 'in' | 'out'): number;
  stackCapacity(): number;
  fault(message: string): void;
  faulted(): boolean;
  /** Whether new steps may start (deadman / mode gating). */
  mayProceed(): boolean;
}

export interface RunnerEvents extends Record<string, unknown> {
  state: { state: RunState };
  step: { index: number };
  finished: { ok: boolean };
}

const tmp = new Matrix4();

/** One primitive inside a compound step (stack pick / place). */
interface Op { start(): string | null; done(): boolean }

export class Runner {
  readonly events = new Emitter<RunnerEvents>();
  state: RunState = 'idle';
  index = 0;
  private steps: Step[] = [];
  private phase: 'start' | 'wait' = 'start';
  private timer = 0;
  private singleStep = false;
  /** True while this run has hit no fault (used for validation). */
  clean = true;
  /** Open Repeat blocks: where each started, its iteration (0-based) and count. */
  private loops: Array<{ start: number; i: number; count: number }> = [];
  /** Compound-step primitives and progress. */
  private ops: Op[] = [];
  private opIndex = 0;
  private opStarted = false;

  /** Outermost Repeat progress, e.g. plate 7 of 20 (null when not inside a Repeat). */
  get iteration(): { i: number; count: number } | null {
    const f = this.loops[0];
    return f ? { i: f.i + 1, count: f.count } : null;
  }

  constructor(private host: RunnerHost) {}

  get active() { return this.state === 'running' || this.state === 'paused'; }

  start(steps: Step[]) {
    this.steps = steps.map((s) => ({ ...s }));
    this.index = 0;
    this.phase = 'start';
    this.clean = true;
    this.loops = [];
    this.ops = [];
    this.singleStep = false;
    this.set('running');
    this.events.emit('step', { index: 0 });
  }

  resume() { if (this.state === 'paused') { this.singleStep = false; this.set('running'); } }
  pause() { if (this.state === 'running') this.set('paused'); }

  /** Execute exactly one step, then pause. Starts a run if idle. */
  step(steps: Step[]) {
    if (!this.active) this.start(steps);
    this.singleStep = true;
    this.set('running');
  }

  abort() {
    if (!this.active) return;
    this.set('aborted');
    this.events.emit('finished', { ok: false });
  }

  onFault() {
    if (!this.active) return;
    this.clean = false;
    this.set('faulted');
    this.events.emit('finished', { ok: false });
  }

  get current(): Step | null { return this.steps[this.index] ?? null; }

  update(dt: number) {
    if (this.state !== 'running') return;
    const h = this.host;
    if (h.faulted()) { this.onFault(); return; }
    const st = this.steps[this.index];
    if (!st) { this.set('done'); this.events.emit('finished', { ok: this.clean }); return; }

    if (this.phase === 'start') {
      if (!h.mayProceed()) return; // wait for the enabling device / mode
      const err = this.begin(st);
      if (err) { h.fault(err); this.onFault(); return; }
      this.phase = 'wait';
      this.timer = 0;
    }
    this.timer += dt;
    if (this.finishedWaiting(st)) {
      this.index = this.nextIndex(st);
      this.phase = 'start';
      this.events.emit('step', { index: this.index });
      if (this.index >= this.steps.length) { this.set('done'); this.events.emit('finished', { ok: this.clean }); return; }
      if (this.singleStep) { this.singleStep = false; this.set('paused'); }
    }
  }

  private nextIndex(st: Step): number {
    if (st.kind === 'loop') {
      this.loops.unshift({ start: this.index, i: 0, count: Math.max(1, st.count) });
      return this.index + 1;
    }
    if (st.kind === 'endLoop') {
      const f = this.loops[0];
      if (f && ++f.i < f.count) return f.start + 1;
      this.loops.shift();
    }
    return this.index + 1;
  }

  /** Build the primitive sequence for a stack pick / place at the current stack height. */
  private stackOps(st: Extract<Step, { kind: 'stackPick' | 'stackPlace' }>): string | null {
    const h = this.host;
    const p = h.point(st.point);
    const what = st.kind === 'stackPick' ? 'Pick from stack' : 'Place on stack';
    if (!p) return `${what}: point "${st.point || '—'}" is not taught.`;
    let level: number;
    if (st.kind === 'stackPick') {
      level = h.stackCount('in') - 1;
      if (level < 0) return 'Pick from stack: the input stack is empty.';
    } else {
      level = h.stackCount('out');
      if (level >= h.stackCapacity()) return 'Place on stack: the output stack is full.';
    }
    // The point is taught at the stack base; each level is one plate height higher (−tool Z).
    const goal = poseMatrix(p, new Matrix4()).multiply(tmp.makeTranslation(0, 0, -(level * STACK_PITCH_MM) / 1000));
    // Approach from above the tower, then descend vertically into the stack.
    const rise = Math.max(0.1, STACK_CLEAR_MM / 1000 - (level * STACK_PITCH_MM) / 1000);
    const above = goal.clone().multiply(tmp.makeTranslation(0, 0, -rise));
    const sol = solvePose(p.q, above, { maxIter: 120 });
    if (!sol.ok) return `${what}: the position above the stack (level ${level + 1}) is out of reach.`;
    const move = (m: () => Move): Op => ({ start: () => { h.startMove(m()); return null; }, done: () => !h.moveActive() });
    const grip: Op = st.kind === 'stackPick'
      ? { start: () => { h.gripperClose(); return null; }, done: () => !h.gripperMoving() }
      : { start: () => { h.gripperOpen(); return null; }, done: () => !h.gripperMoving() };
    this.ops = [
      move(() => new MoveJ(h.q(), sol.q, 'mNomSpeed')),
      move(() => new MoveL(h.q(), goal, st.speed)),
      grip,
      move(() => new MoveL(h.q(), above, st.speed)),
    ];
    this.opIndex = 0;
    this.opStarted = false;
    return null;
  }

  /** Advance the compound step; true when all its primitives are done. */
  private runOps(): boolean {
    while (this.opIndex < this.ops.length) {
      const op = this.ops[this.opIndex];
      if (!this.opStarted) {
        if (!this.host.mayProceed()) return false;
        const err = op.start();
        if (err) { this.host.fault(err); return false; }
        this.opStarted = true;
        return false; // give the primitive a tick to begin
      }
      if (!op.done()) return false;
      this.opIndex++;
      this.opStarted = false;
    }
    return true;
  }

  private begin(st: Step): string | null {
    const h = this.host;
    const needPoint = (name: string) => h.point(name);
    switch (st.kind) {
      case 'movej': {
        const p = needPoint(st.point);
        if (!p) return `MoveJ: point "${st.point || '—'}" is not taught.`;
        h.startMove(new MoveJ(h.q(), p.q, st.speed));
        return null;
      }
      case 'movel': {
        const p = needPoint(st.point);
        if (!p) return `MoveL: point "${st.point || '—'}" is not taught.`;
        h.startMove(new MoveL(h.q(), poseMatrix(p, tmp).clone(), st.speed));
        return null;
      }
      case 'appro': {
        const p = needPoint(st.point);
        if (!p) return `Approach: point "${st.point || '—'}" is not taught.`;
        // appro(p, {0,0,−offset}): back off along the tool's approach axis.
        const goal = poseMatrix(p, new Matrix4()).multiply(tmp.makeTranslation(0, 0, -st.offset / 1000));
        if (st.motion === 'L') { h.startMove(new MoveL(h.q(), goal, st.speed)); return null; }
        const sol = solvePose(p.q, goal, { maxIter: 100 });
        if (!sol.ok) return `Approach ${st.point}: the approach point (${st.offset} mm back) is out of reach.`;
        h.startMove(new MoveJ(h.q(), sol.q, st.speed));
        return null;
      }
      case 'open': h.gripperOpen(); return null;
      case 'close': h.gripperClose(); return null;
      case 'wait': return null;
      case 'dispense': h.dispense(); return null;
      case 'trayOut': h.trayOut(); return null;
      case 'trayIn': return h.trayIn() ? null : 'Tray retract refused.';
      case 'waitRead':
        if (h.readerState() === 'idle') return 'Wait for read: no plate is being read. Retract the tray with a plate on it first.';
        return null;
      case 'loop':
      case 'endLoop':
        return null;
      case 'stackPick':
      case 'stackPlace':
        return this.stackOps(st);
    }
  }

  private finishedWaiting(st: Step): boolean {
    const h = this.host;
    switch (st.kind) {
      case 'movej': case 'movel': case 'appro': return !h.moveActive();
      case 'open': case 'close': return !h.gripperMoving();
      case 'wait': return this.timer >= st.seconds;
      case 'dispense': return h.dispenserReady();
      case 'trayOut': return h.trayState() === 'out';
      case 'trayIn': return h.trayState() === 'in';
      case 'waitRead': return h.readerState() === 'done';
      case 'loop': case 'endLoop': return true;
      case 'stackPick': case 'stackPlace': return this.runOps();
    }
  }

  private set(s: RunState) {
    if (this.state === s) return;
    this.state = s;
    this.events.emit('state', { state: s });
  }
}
