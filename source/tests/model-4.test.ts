/*
 * Tests of what only a Model 4 has. None of them needs a Radio Shack ROM or a disk.
 */
import { strict as assert } from "node:assert";
import { test } from "node:test";
import { CONTROL, F3, strokeFor } from "../src/keyboard";
import { Launcher } from "../src/launcher";
import { Machine } from "../src/machine";
import { Taps } from "../src/taps";

const ROM_BYTE = 0x12;
const OPTIONS = 0x84, MODE = 0xEC;
/** A Model 4 whose ROM starts with the code, or is full of one byte. */
const machineWith = (...code: number[]): Machine => {
    const rom = new Uint8Array(0x3800).fill(code.length ? 0 : ROM_BYTE);
    rom.set(code);
    return new Machine(rom, 4);
};

test("a Model 4 starts as a Model III", () => {
    const machine = machineWith();
    machine.write(0, 0x34);
    machine.write(0x3C00, 0x41);
    machine.write(0xFFFF, 0x56);
    assert.deepEqual([machine.read(0), machine.read(0x3C00), machine.read(0xFFFF)], [ROM_BYTE, 0x41, 0x56]);
    assert.equal(machine.screenText().length, 16);
    assert.equal(machine.screenText()[0], "A");
    assert.ok(machine.showsRom);
});

test("the four arrangements put the ROM, keyboard and screen where the manual says", () => {
    const machine = machineWith();
    machine.output(OPTIONS, 3);
    for (const address of [0, 0x3801, 0x3C00, 0xF401, 0xF800]) machine.write(address, 0x99);
    machine.write(0x4000, 0x98);
    machine.keyboard.press(strokeFor("@")!.key);
    const seen = [0, 1, 2, 3].map(arrangement => {
        machine.output(OPTIONS, arrangement);
        return [0, 0x3801, 0x3C00, 0x4000, 0xF401, 0xF800].map(address => machine.read(address));
    });
    assert.deepEqual(seen, [
        [ROM_BYTE, 1, 0x20, 0x98, 0x99, 0x99],
        [0x99, 1, 0x20, 0x98, 0x99, 0x99],
        [0x99, 0x99, 0x99, 0x98, 1, 0x20],
        [0x99, 0x99, 0x99, 0x98, 0x99, 0x99],
    ]);
});

test("bits 4 to 6 swap the two halves of memory for the banks beyond 64K", () => {
    const machine = machineWith();
    // The same place in the lower and in the upper half.
    const low = 0x1000, high = 0x9000;
    const choose = (banks: number): void => machine.output(OPTIONS, banks << 4 | 3);
    // Banks 0 and 1, then 2 and 3 in the upper half.
    choose(0);
    machine.write(low, 0xB0);
    machine.write(high, 0xB1);
    choose(2);
    machine.write(high, 0xB2);
    choose(3);
    machine.write(high, 0xB3);
    const seen = [0, 2, 3, 6, 7].map(banks => {
        choose(banks);
        return [machine.read(low), machine.read(high)];
    });
    assert.deepEqual(seen, [[0xB0, 0xB1], [0xB0, 0xB2], [0xB0, 0xB3], [0xB2, 0xB1], [0xB3, 0xB1]]);
});

test("the large screen has 24 lines of 80, and a program can reach half of it at 3C00", () => {
    const machine = machineWith();
    machine.output(OPTIONS, 2 | 4);
    machine.write(0xF800 + 80 * 23 + 79, 0x5A);
    machine.write(0xF800 + 0x400, 0x59);
    const lines = machine.screenText();
    assert.equal(lines.length, 24);
    assert.equal(lines[23], " ".repeat(79) + "Z");
    machine.output(OPTIONS, 0x80 | 4);
    assert.equal(machine.read(0x3C00), 0x59);
    // Its screen chip can also start at the second half, for 64 by 16.
    machine.output(OPTIONS, 0);
    machine.output(0x88, 12);
    machine.output(0x89, 4);
    assert.equal(machine.screenText()[0], "Y");
});

test("what changes the picture makes the page draw it again", () => {
    const machine = machineWith();
    const changes = (action: () => void): boolean => {
        const before = machine.screenVersion;
        action();
        return machine.screenVersion !== before;
    };
    assert.ok(changes(() => machine.write(0x3C00, 0x41)));
    assert.ok(!changes(() => machine.write(0x3C00, 0x41)));
    assert.ok(!changes(() => machine.write(0x5000, 0x41)));
    assert.ok(changes(() => machine.output(OPTIONS, 4)));
    assert.ok(changes(() => machine.output(OPTIONS, 4 | 8)));
    assert.ok(machine.canInvert);
});

test("a Model 4 does twice as much at full speed, where its timer is twice as fast", () => {
    // At 38: IN A,(EC); INC HL; EI; RET. At 0: LD SP,5000; LD HL,0; IM 1; LD A,4; OUT (E0),A; EI; INC DE; JR to it.
    const rom = new Uint8Array(0x3B + 3);
    rom.set([0x31, 0x00, 0x50, 0x21, 0, 0, 0xED, 0x56, 0x3E, 4, 0xD3, 0xE0, 0xFB, 0x13, 0x18, 0xFD]);
    rom.set([0xDB, 0xEC, 0x23, 0xFB, 0xC9], 0x38);
    // Few enough for the loops to fit in DE.
    const SECONDS = 0.28;
    const run = (mode: number): { ticks: number; loops: number } => {
        const machine = new Machine(rom, 4);
        machine.output(MODE, mode);
        machine.run(machine.clockRate * SECONDS);
        return { ticks: machine.cpu.hl, loops: machine.cpu.de };
    };
    const slow = run(0), fast = run(0x40);
    assert.ok(slow.ticks === 8 && Math.abs(fast.ticks - 16) <= 1, `${slow.ticks} and ${fast.ticks} ticks`);
    assert.ok(Math.abs(fast.loops / slow.loops - 2) < 0.02);
    // INC DE takes 6 T-states and JR 12, and the interrupts take a little more.
    assert.ok(Math.abs(slow.loops / (2_027_520 * SECONDS / 18) - 1) < 0.005);
});

test("port 90 makes sound", () => {
    // LD A,1; OUT (90),A; XOR A; OUT (90),A; JR to the start.
    const machine = machineWith(0x3E, 1, 0xD3, 0x90, 0xAF, 0xD3, 0x90, 0x18, 0xF7);
    machine.run(machine.clockRate / 10);
    const samples = machine.sound.take(machine.cpu.clock, machine.clockRate, 48000)!;
    assert.ok(samples.some(sample => sample > 0.1));
});

test("CTRL goes down with the key tapped after it", () => {
    const machine = machineWith(), { keyboard } = machine;
    const taps = new Taps(keyboard, () => true, machine.clockRate, keyboard.hold);
    const tap = taps.press(strokeFor("C")!.key, [CONTROL]);
    taps.update(0);
    assert.deepEqual([machine.read(0x3801), machine.read(0x3880)], [8, 4]);
    taps.release(tap);
    keyboard.advance(keyboard.hold);
    assert.deepEqual([machine.read(0x3801), machine.read(0x3880)], [0, 0]);
    keyboard.press(F3);
    assert.equal(machine.read(0x3880), 0x40);
});

test("a program for a Model 4 system isn't started without one", () => {
    const start = (address: number, machine: Machine): void => {
        ["READY", ">"].forEach((line, row) => [...line].forEach((character, column) =>
            machine.write(0x3C00 + row * 64 + column, character.charCodeAt(0))));
        new Launcher(machine, { kind: "machine", blocks: [{ address, bytes: Uint8Array.of(0) }], start: address, fromDisk: true }).update();
    };
    assert.throws(() => start(0x3000, machineWith()), /needs a Model 4 system/);
    const machine = machineWith();
    start(0x5200, machine);
    assert.equal(machine.cpu.pc, 0x5200);
});
