/*
 * Tests of disk files, the disk controller and the drives. The disks are made here.
 */
import { strict as assert } from "node:assert";
import { test } from "node:test";
import { Disk, readDisk } from "../src/disk";
import { Chip, DiskController } from "../src/disk-controller";
import { SPACE } from "../src/keyboard";
import { Machine } from "../src/machine";
import { Pace } from "../src/pace";

const SECTOR = 256, CLOCK = 2_000_000;
const BUSY = 0x01, REQUEST = 0x02, LOST = 0x04, BAD_CRC = 0x08, NOT_FOUND = 0x10, PROTECTED = 0x40, NOT_READY = 0x80;

/** What a sector holds in the test disks: different for each sector and place in it. */
const contents = (track: number, sector: number, size = SECTOR): Uint8Array =>
    Uint8Array.from({ length: size }, (_, i) => track * 7 + sector * 31 + i & 0xFF);

function jv1(tracks = 35): Uint8Array {
    const file = new Uint8Array(tracks * 10 * SECTOR);
    for (let i = 0; i < tracks * 10; i++) file.set(contents(Math.floor(i / 10), i % 10), i * SECTOR);
    file.set([0x00, 0xFE, 0x11]);
    return file;
}

/** A JV3 file with two sides in double density, sectors 1 to 18. */
function jv3(flags = 0, writable = 0xFF): Uint8Array {
    const list = new Uint8Array(2901 * 3 + 1).fill(0xFF), data: Uint8Array[] = [];
    for (let track = 0; track < 3; track++) for (const side of [0, 1]) for (let sector = 1; sector <= 18; sector++) {
        list.set([track, sector, 0x80 | side << 4 | (track === 2 ? flags : 0)], data.length * 3);
        data.push(contents(track + side * 10, sector));
    }
    list[2901 * 3] = writable;
    const file = new Uint8Array(list.length + data.length * SECTOR);
    file.set(list);
    data.forEach((bytes, i) => file.set(bytes, list.length + i * SECTOR));
    return file;
}

/** Works the controller like a program that looks at it every so many T-states. */
class Program {
    readonly controller: DiskController;
    clock = 1000;

    constructor(chip: Chip, disk: Disk | undefined, readonly every = 20) {
        this.controller = new DiskController(chip, CLOCK);
        this.controller.disks[0] = disk;
        this.select(0, chip === 1793);
    }

    private side = 0;
    private double = false;

    select(side: number, double: boolean): void {
        this.side = side;
        this.double = double;
        this.keepTurning();
    }

    private keepTurning(): void {
        this.controller.advance(this.clock);
        this.controller.select(0, this.side, this.double);
    }

    /** Runs a command to its end, and returns the status and the bytes that came. */
    command(command: number, send: ArrayLike<number> = []): { status: number; bytes: Uint8Array } {
        const controller = this.controller, bytes: number[] = [], isWrite = [0xA, 0xB, 0xF].includes(command >> 4);
        let sent = 0;
        this.keepTurning();
        controller.writeCommand(command);
        const deadline = this.clock + CLOCK * 5;
        for (;;) {
            this.clock += this.every;
            assert.ok(this.clock < deadline, "the command ends");
            controller.advance(this.clock);
            const status = controller.readStatus();
            if (command >= 0x80 && status & REQUEST) {
                if (!isWrite) bytes.push(controller.readData());
                else if (sent < send.length) controller.writeData(send[sent++]);
            }
            if (!(status & BUSY)) return { status, bytes: Uint8Array.from(bytes) };
        }
    }

    seek(track: number): number {
        this.controller.writeData(track);
        return this.command(0x1F).status;
    }

    read(track: number, sector: number, command = 0x88): { status: number; bytes: Uint8Array } {
        this.seek(track);
        this.controller.writeSector(sector);
        return this.command(command);
    }
}

test("every sector of a JV1 file can be read, and the directory has its own mark", () => {
    const program = new Program(1771, readDisk(jv1()));
    program.command(0x03);
    for (const track of [1, 34, 17]) {
        for (let sector = 0; sector < 10; sector++) {
            const { status, bytes } = program.read(track, sector);
            assert.deepEqual(bytes, contents(track, sector));
            assert.equal(status, track === 17 ? 0x20 : 0);
        }
    }
    assert.equal(program.read(3, 10).status, NOT_FOUND);
});

test("a JV3 file has both sides, double density, bad sectors and write protection", () => {
    const program = new Program(1793, readDisk(jv3(0x08, 0)));
    assert.deepEqual(program.read(1, 18), { status: 0, bytes: contents(1, 18) });
    program.select(1, true);
    assert.deepEqual(program.read(1, 5), { status: 0, bytes: contents(11, 5) });
    assert.equal(program.read(2, 5).status, BAD_CRC);
    program.controller.writeSector(1);
    assert.equal(program.command(0xA8).status, PROTECTED);
    program.select(0, false);
    assert.equal(program.read(1, 18).status, NOT_FOUND);
});

test("a disk keeps what is written, in a DMK file that reads the same", () => {
    for (const [chip, file, sector] of [[1771, jv1(), 0], [1793, jv3(), 1]] as const) {
        const disk = readDisk(file), program = new Program(chip, disk), data = contents(99, 9);
        program.seek(1);
        program.controller.writeSector(sector);
        assert.equal(program.command(chip === 1771 ? 0xA9 : 0xA1, data).status, 0);
        assert.equal(disk.version, 1);
        const again = new Program(chip, readDisk(disk.contents));
        assert.deepEqual(again.read(1, sector), { status: 0x20, bytes: data });
        assert.deepEqual(again.read(1, sector + 1).bytes, contents(1, sector + 1));
        assert.deepEqual(again.read(1, sector + 9).bytes, contents(1, sector + 9));
    }
});

test("the sectors that changed on one disk can be put on another", () => {
    for (const [chip, file, sector] of [[1771, jv1(), 0], [1793, jv3(), 1]] as const) {
        const played = readDisk(file), before = played.sectors(), program = new Program(chip, played), data = contents(99, 9);
        program.seek(1);
        program.controller.writeSector(sector);
        program.command(chip === 1771 ? 0xA9 : 0xA1, data);
        const changed = new Map([...played.sectors()].filter(([name, bytes]) => String(bytes) !== String(before.get(name))));
        assert.deepEqual([...changed.keys()], [`1.0.${sector}.${chip === 1771 ? "s" : "d"}`]);
        const other = readDisk(file);
        other.setSectors(new Map([...changed, ["1.0.2.s", new Uint8Array(3)], ["90.0.1.d", new Uint8Array(257)]]));
        assert.deepEqual(other.contents, played.contents);
    }
});

test("reading several sectors goes on until there are no more", () => {
    const program = new Program(1793, readDisk(jv3()));
    const { status, bytes } = program.read(1, 17, 0x98);
    assert.equal(status, NOT_FOUND);
    assert.deepEqual(bytes, Uint8Array.of(...contents(1, 17), ...contents(1, 18)));
});

test("a program that is too slow loses bytes", () => {
    const slow = new Program(1793, readDisk(jv3()), 90);
    assert.equal(slow.read(1, 3).status & LOST, LOST);
});

test("a track formatted by a program holds its sectors", () => {
    for (const double of [false, true]) {
        const disk = readDisk(jv1()), chip = double ? 1793 : 1771, repeat = (n: number, byte: number) => new Array<number>(n).fill(byte);
        const sectors = [0, 1, 2].flatMap(sector => double
            ? [...repeat(12, 0), 0xF5, 0xF5, 0xF5, 0xFE, 40, 0, sector, 1, 0xF7, ...repeat(22, 0x4E), ...repeat(12, 0), 0xF5, 0xF5, 0xF5, 0xFB, ...repeat(256, 0x6D), 0xF7, ...repeat(24, 0x4E)]
            : [...repeat(6, 0), 0xFE, 40, 0, sector, 1, 0xF7, ...repeat(11, 0xFF), ...repeat(6, 0), 0xFB, ...repeat(256, 0xE5), 0xF7, ...repeat(12, 0xFF)]);
        const program = new Program(chip, disk);
        program.command(0x03);
        // Beyond the end of the disk so far, without checking for a track that isn't there.
        program.controller.writeData(40);
        program.command(0x13);
        program.command(0xF4, [...sectors, ...repeat(7000, double ? 0x4E : 0xFF)]);
        assert.equal(disk.tracks, 41);
        const again = new Program(chip, readDisk(disk.contents));
        assert.deepEqual(again.read(40, 2), { status: 0, bytes: new Uint8Array(256).fill(double ? 0x6D : 0xE5) });
        const header = again.command(0xC0).bytes;
        assert.deepEqual([...header.subarray(0, 2), header[3]], [40, 0, 1]);
        again.select(0, double);
        assert.equal(again.command(0xE4).bytes.length, double ? 6272 : 3136);
    }
});

test("the head's position and the drive's state show in the status", () => {
    const program = new Program(1771, readDisk(jv1()));
    assert.equal(program.command(0x03).status & 0x04, 0x04);
    assert.equal(program.command(0x53).status & 0x04, 0);
    assert.equal(program.controller.readTrack(), 1);
    program.controller.writeTrack(9);
    program.controller.writeData(9);
    assert.equal(program.command(0x17).status & NOT_FOUND, NOT_FOUND, "verifying finds another track than it should");
    program.clock += CLOCK * 4;
    program.controller.advance(program.clock);
    assert.equal(program.controller.readStatus() & NOT_READY, NOT_READY, "the motor has stopped");
});

test("a command can be stopped, also without a disk", () => {
    const program = new Program(1771, undefined);
    program.controller.writeCommand(0x88);
    program.controller.advance(program.clock += CLOCK);
    assert.equal(program.controller.readStatus() & BUSY, BUSY);
    program.controller.writeCommand(0xD0);
    assert.equal(program.controller.readStatus() & BUSY, 0);
    assert.equal(program.controller.interrupt, false);
});

test("other files are refused", () => {
    assert.throws(() => readDisk(new Uint8Array(1000)), /isn't a disk file/);
    assert.throws(() => readDisk(new Uint8Array(0)), /isn't a disk file/);
});

/** A computer with a program in its ROM, and the program's other parts at their addresses. */
function computer(model: 1 | 3, disk: Disk, parts: Record<number, number[]>): Machine {
    const rom = new Uint8Array(0x3800);
    for (const [address, code] of Object.entries(parts)) rom.set(code, Number(address));
    return new Machine(rom, model, [disk]);
}

test("a Model I program reads a sector through memory addresses", () => {
    const machine = computer(1, readDisk(jv1()), { 0: [
        0x3E, 0x01, 0x32, 0xE1, 0x37,       // LD A,1; LD (37E1),A
        0x21, 0xEC, 0x37, 0x11, 0xEF, 0x37, // LD HL,37EC; LD DE,37EF
        0x36, 0x03,                         // LD (HL),3: restore
        0x06, 0x00, 0x10, 0xFE,             // LD B,0; DJNZ $
        0xCB, 0x46, 0x20, 0xFC,             // BIT 0,(HL); JR NZ
        0x3E, 0x04, 0x32, 0xEE, 0x37,       // LD A,4; LD (37EE),A
        0x01, 0x00, 0x50, 0x36, 0x8C,       // LD BC,5000; LD (HL),8C: read
        0xCB, 0x4E, 0x28, 0xFC,             // BIT 1,(HL); JR Z
        0x1A, 0x02, 0x0C, 0x20, 0xF7,       // LD A,(DE); LD (BC),A; INC C; JR NZ
        0x76,                               // HALT
    ] });
    machine.run(machine.clockRate);
    assert.ok(machine.cpu.halted);
    assert.deepEqual(machine.memory.slice(0x5000, 0x5100), contents(0, 4));
    // The end of the command shows with the timer's interrupts until the status is read.
    assert.equal(machine.read(0x37E0) & 0x40, 0x40);
    machine.read(0x37EC);
    assert.equal(machine.read(0x37E0) & 0x40, 0);
});

test("a Model III program reads a sector with the processor held up for each byte", () => {
    const machine = computer(3, readDisk(jv3()), {
        0: [
            0x31, 0x00, 0x60, 0x3E, 0x81, 0xD3, 0xF4, // LD SP,6000; LD A,81; OUT (F4),A: double density
            0x3E, 0x03, 0xD3, 0xF0,                   // LD A,3; OUT (F0),A: restore
            0x06, 0x00, 0x10, 0xFE,                   // LD B,0; DJNZ $
            0xDB, 0xF0, 0xCB, 0x47, 0x20, 0xFA,       // IN A,(F0); BIT 0,A; JR NZ
            0x3E, 0x07, 0xD3, 0xF2,                   // LD A,7; OUT (F2),A
            0x3E, 0x80, 0xD3, 0xE4,                   // LD A,80; OUT (E4),A: interrupt at the end
            0x21, 0x00, 0x50, 0x01, 0xF3, 0x00,       // LD HL,5000; LD BC,00F3
            0x3E, 0x80, 0xD3, 0xF0,                   // LD A,80; OUT (F0),A: read
            0x10, 0xFE,                               // DJNZ $
            0xDB, 0xF0, 0xE6, 0x02, 0x28, 0xFA,       // IN A,(F0); AND 2; JR Z
            0xED, 0xA2, 0x3E, 0xC1,                   // INI; LD A,C1
            0xD3, 0xF4, 0xED, 0xA2, 0x18, 0xFA,       // OUT (F4),A: wait; INI; JR back, until interrupted
        ],
        0x66: [0xDB, 0xE4, 0x32, 0x00, 0x52, 0xDB, 0xF0, 0x32, 0x01, 0x52, 0x76], // Keeps E4 and F0; HALT
    });
    machine.run(machine.clockRate);
    assert.ok(machine.cpu.halted);
    assert.deepEqual(machine.memory.slice(0x5000, 0x5100), contents(0, 7));
    assert.deepEqual([...machine.memory.subarray(0x5200, 0x5202)], [0x7F, 0]);
});

test("a computer without drives says so", () => {
    const machine = new Machine(new Uint8Array(0x3000), 1);
    assert.equal(machine.read(0x37EC), 0xFF);
    assert.equal(machine.hasDrives, false);
});

test("the computer hurries only while a program uses a disk and nobody presses a key", () => {
    // LD A,1; LD (37E1),A; JR to itself or, once 5000 isn't 0, to a loop that leaves the drive alone.
    const code = [0x3E, 0x01, 0x32, 0xE1, 0x37, 0x3A, 0x00, 0x50, 0xB7, 0x28, 0xF5, 0x18, 0xFE];
    const start = (canHurry: boolean): { machine: Machine; frame: () => number } => {
        const machine = computer(1, readDisk(jv1()), { 0: code });
        machine.memory[0x5000] = 0;
        const pace = new Pace(machine, canHurry, () => undefined, () => 0);
        return { machine, frame: () => {
            const before = machine.cpu.clock;
            pace.run(1 / 60);
            const seconds = (machine.cpu.clock - before) / machine.clockRate;
            assert.equal(pace.hurried, seconds > 0.1);
            return seconds;
        } };
    };
    assert.ok(start(false).frame() < 0.02);
    const { machine, frame } = start(true);
    assert.ok(frame() > 0.9);
    machine.memory[0x5000] = 1;
    // The program may still be starting for as long as the motor runs.
    const seconds = Array.from({ length: 10 }, frame);
    assert.ok(seconds[0] > 0.9 && seconds[9] < 0.02);
    machine.memory[0x5000] = 0;
    machine.cpu.pc = 0;
    assert.ok(frame() > 0.9);
    machine.keyboard.press(SPACE);
    assert.ok(frame() < 0.02);
    machine.keyboard.release(SPACE);
    for (let i = 0; i < 20; i++) frame();
    assert.ok(frame() > 0.9, "it hurries again after the key");
    machine.memory[0x5000] = 1;
    frame();
    assert.ok(frame() < 0.02, "but not for long after the disk, now that someone is playing");
});
