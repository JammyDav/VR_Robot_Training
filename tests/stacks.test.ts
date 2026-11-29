import { describe, it, expect } from 'vitest';
import { Controller } from '../src/core/Controller';
import { loadRunExample, DemoRun } from '../src/core/cell/demo';
import { generateVal3, stepDepths, STACK_CLEAR_MM } from '../src/core/program/program';
import { stackSeat } from '../src/core/cell/geometry';
import { Vector3 } from 'three';

const DT = 1 / 90;

describe('plate stackers: whole run 1 → 20', () => {
  it('runs all 20 plates: each dispensed, read, and stacked in order on the output stack', { timeout: 120_000 }, () => {
    const c = new Controller();
    loadRunExample(c);
    c.setMode('test');
    c.speedOverride = 1;
    expect(c.cell.stackCount('in')).toBe(20);
    const order: number[] = [];
    c.cell.events.on('released', (e) => { if (e.where === 'stackOut' && e.seated) order.push(e.num); });
    const faults: string[] = [];
    c.events.on('fault', (e) => { if (e.message) faults.push(e.message); });
    expect(c.runProgram()).toBe(true);
    let t = 0;
    while (c.runner.active && t < 1500) { c.setEnableLevel(0.5); c.update(DT); t += DT; }
    expect(faults).toEqual([]);
    expect(c.runState).toBe('done');
    expect(c.cell.stackCount('in')).toBe(0);
    expect(c.cell.stackCount('out')).toBe(20);
    expect(order).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
    const out = c.cell.stackPlates('out');
    out.forEach((p, level) => {
      expect(p.fill).toBe('read');
      expect(p.num).toBe(level + 1); // plate 1 at the bottom, plate 20 on top
      expect(new Vector3().setFromMatrixPosition(p.pose).distanceTo(new Vector3().setFromMatrixPosition(stackSeat('out', level)))).toBeLessThan(1e-9);
    });
    expect(c.validated).toBe(true);
  });

  it('?demo=run repeats unattended: two whole runs without the enabling device', { timeout: 240_000 }, () => {
    const c = new Controller();
    const demo = new DemoRun(c, 1);
    let runs = 0;
    c.runner.events.on('finished', (e) => { if (e.ok) runs++; });
    const faults: string[] = [];
    c.events.on('fault', (e) => { if (e.message) faults.push(e.message); });
    for (let t = 0; t < 3000 && runs < 2; t += DT) { c.setEnableLevel(0); c.update(DT); demo.update(DT); }
    expect(faults).toEqual([]);
    expect(runs).toBe(2);
  });

  it('an empty input stack faults with a clear message', () => {
    const c = new Controller();
    loadRunExample(c);
    c.cell.reset(); // no plates
    c.setMode('test');
    c.runProgram();
    for (let t = 0; c.runner.active && t < 30; t += DT) { c.setEnableLevel(0.5); c.update(DT); }
    expect(c.fault).toMatch(/input stack is empty/);
  });

  it('unmatched Repeat refuses to run', () => {
    const c = new Controller();
    loadRunExample(c);
    const end = c.program.steps.find((s) => s.kind === 'endLoop')!;
    c.program.remove(end.id);
    c.setMode('test');
    const reasons: string[] = [];
    c.events.on('denied', (e) => reasons.push(e.reason));
    expect(c.runProgram()).toBe(false);
    expect(reasons[0]).toMatch(/no matching End repeat/);
  });

  it('VAL3 view renders the loop with a computed stack level', () => {
    const c = new Controller();
    loadRunExample(c);
    const { lines } = generateVal3(c.program.steps);
    const text = lines.join('\n');
    expect(text).toContain('for nPlate = 1 to 20');
    expect(text).toContain('endFor');
    expect(text).toContain('nLevel = nStackIn - 1');
    expect(text).toContain('movel(appro(pStackIn, {0,0,-nLevel * 14.35,0,0,0}), tGripper, mSlow)');
    expect(text).toContain(`max(nLevel * 14.35 + 100, ${STACK_CLEAR_MM})`);
    expect(text).toContain('nStackOut = nStackOut + 1');
    // Steps inside the Repeat are indented one level.
    const depths = stepDepths(c.program.steps);
    expect(Math.max(...depths)).toBe(1);
  });
});
