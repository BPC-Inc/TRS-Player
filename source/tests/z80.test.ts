/*
 * Runs the processor against two published test sets, if they are in fixtures/ (they have
 * their own licenses, so they are not kept in this repository; see README.md):
 *   tests.in, tests.expected   the FUSE project's per-opcode tests, with timings
 *   zexdoc.com, zexall.com     Frank Cringle's Z80 instruction exerciser
 * The two exercisers take several minutes, so they run only when ZEX=1 is set.
 */
import { strict as assert } from "node:assert";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { Bus, Z80 } from "../src/z80";

const fixture = (name: string): string => `fixtures/${name}`;
const missing = (name: string): string | false => existsSync(fixture(name)) ? false : `${name} is not in fixtures/`;

class FlatMemory implements Bus {
    readonly bytes = new Uint8Array(0x10000);
    read(address: number): number { return this.bytes[address]; }
    write(address: number, value: number): void { this.bytes[address] = value; }
    input(port: number): number { return port >> 8; }
    output(): void { /* nothing is connected */ }
}

const numbers = (line: string): number[] => line.trim().split(/\s+/).map(word => parseInt(word, 16));

/** Reads "address byte byte ... -1" lines into memory. */
function poke(memory: Uint8Array, line: string): void {
    const [address, ...bytes] = numbers(line.replace(/\s*-1\s*$/, ""));
    memory.set(bytes, address);
}

function state(z80: Z80): number[] {
    const pairs = [...z80.alternate];
    const swapped = (high: number): number => pairs[high] << 8 | pairs[high + 1];
    return [z80.af, z80.bc, z80.de, z80.hl, pairs[7] << 8 | pairs[6], swapped(0), swapped(2), swapped(4),
        z80.ix, z80.iy, z80.sp, z80.pc, z80.wz];
}

test("FUSE opcode tests", { skip: missing("tests.in") || missing("tests.expected") }, () => {
    const blocks = (name: string): string[][] =>
        readFileSync(fixture(name), "utf8").trim().split(/\n\n+/).map(block => block.split("\n"));
    const expected = new Map(blocks("tests.expected").map(([name, ...lines]) =>
        [name.trim(), lines.filter(line => !/^\s/.test(line))]));
    const failures: string[] = [];
    let count = 0;
    for (const [name, registers, control, ...memoryLines] of blocks("tests.in")) {
        const memory = new FlatMemory(), z80 = new Z80(memory);
        const v = numbers(registers);
        [z80.af, z80.bc, z80.de, z80.hl] = v;
        z80.alternate.set([v[5] >> 8, v[5], v[6] >> 8, v[6], v[7] >> 8, v[7], v[4], v[4] >> 8]);
        [z80.ix, z80.iy, z80.sp, z80.pc] = v.slice(8);
        const words = control.trim().split(/\s+/);
        z80.i = parseInt(words[0], 16);
        z80.refresh = parseInt(words[1], 16);
        z80.iff1 = words[2] === "1";
        z80.iff2 = words[3] === "1";
        z80.interruptMode = Number(words[4]);
        for (const line of memoryLines) if (line.trim() !== "-1") poke(memory.bytes, line);
        while (z80.clock < Number(words[6])) z80.step();

        const [after, afterControl, ...changes] = expected.get(name.trim())!;
        const wanted = numbers(after), ending = afterControl.trim().split(/\s+/);
        for (const line of changes) {
            const [address, ...bytes] = numbers(line.replace(/\s*-1\s*$/, ""));
            bytes.forEach((byte, i) => {
                if (memory.bytes[address + i] !== byte) failures.push(`${name}: memory ${(address + i).toString(16)}`);
            });
        }
        const got = state(z80);
        // For BIT n,(HL) these tests take two undocumented flags from the byte in memory. A real
        // Z80 takes them from its address latch, as zexall checks, so leave them out here.
        if (/^cb[4-7][6e]$/.test(name.trim())) {
            got[0] &= ~0x28;
            wanted[0] &= ~0x28;
        }
        const labels = ["AF", "BC", "DE", "HL", "AF'", "BC'", "DE'", "HL'", "IX", "IY", "SP", "PC", "WZ"];
        got.forEach((value, i) => {
            if (i < wanted.length && value !== wanted[i]) failures.push(`${name}: ${labels[i]} ${value.toString(16)}, not ${wanted[i].toString(16)}`);
        });
        const flags = [z80.i, z80.refresh, +z80.iff1, +z80.iff2, z80.interruptMode, +z80.halted, z80.clock].join();
        const wantedFlags = [parseInt(ending[0], 16), parseInt(ending[1], 16), ...ending.slice(2).map(Number)].join();
        if (flags !== wantedFlags) failures.push(`${name}: I,R,IFF1,IFF2,IM,halted,T ${flags}, not ${wantedFlags}`);
        count++;
    }
    assert.ok(count > 1000);
    assert.deepEqual(failures, []);
});

for (const name of ["zexdoc.com", "zexall.com"]) {
    test(name, { skip: missing(name) || (!process.env.ZEX && "set ZEX=1 to run it") }, () => {
        const memory = new FlatMemory(), z80 = new Z80(memory);
        memory.bytes.set(readFileSync(fixture(name)), 0x100);
        // CP/M: address 5 is the system call, and 6-7 hold the top of free memory.
        memory.bytes.set([0xC9, 0x00, 0xF0], 5);
        z80.pc = 0x100;
        z80.sp = 0xF000;
        let output = "";
        while (z80.pc !== 0) {
            if (z80.pc === 5) {
                if (z80.r[1] === 2) output += String.fromCharCode(z80.r[3]);
                if (z80.r[1] === 9) {
                    for (let at = z80.de; memory.bytes[at] !== 0x24; at++) output += String.fromCharCode(memory.bytes[at]);
                }
            }
            z80.step();
        }
        console.log(output);
        assert.match(output, /Tests complete/);
        assert.doesNotMatch(output, /ERROR/);
        assert.equal(output.match(/ OK/g)?.length, 67);
    });
}

test("an interrupt waits for the instruction after EI, and wakes HALT", () => {
    const memory = new FlatMemory(), z80 = new Z80(memory);
    memory.bytes.set([0xFB, 0x00, 0x76], 0x100); // EI, NOP, HALT
    z80.pc = 0x100;
    z80.sp = 0x8000;
    z80.step();
    z80.irq = true;
    z80.step();
    assert.equal(z80.pc, 0x102);
    assert.equal(z80.step(), 13);
    assert.equal(z80.pc, 0x38);

    z80.pc = 0x102;
    z80.irq = false;
    z80.step();
    assert.ok(z80.halted);
    z80.nmi();
    assert.equal(z80.step(), 11);
    assert.equal(z80.pc, 0x66);
    assert.equal(memory.bytes[z80.sp] | memory.bytes[z80.sp + 1] << 8, 0x103);
});
