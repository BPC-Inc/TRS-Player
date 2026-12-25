/*
 * Tests of the computer, the keyboard, sound and program loading. None of them needs a
 * Radio Shack ROM.
 */
import { strict as assert } from "node:assert";
import { test } from "node:test";
import { DEMO_ROM } from "./demo/demo-rom";
import { drawingsAreComplete } from "../src/font";
import { BREAK, ENTER, Keyboard, SHIFT, strokeFor } from "../src/keyboard";
import { Launcher } from "../src/launcher";
import { Machine } from "../src/machine";
import { basicImage, BasicProgram, readProgram, tokenize, WORDS } from "../src/program";
import { addRomFile } from "../src/rom";
import { Sound } from "../src/sound";
import { Taps } from "../src/taps";

const bytes = (text: string): Uint8Array => Uint8Array.from(text, character => character.charCodeAt(0));
const machineWith = (...code: number[]): Machine => new Machine(Uint8Array.from(code), 3);

/** Writes text on the screen the way a ROM would, clearing the rest. */
function show(machine: Machine, ...lines: string[]): void {
    for (let at = 0; at < 1024; at++) machine.write(0x3C00 + at, 0x20);
    lines.forEach((line, row) => bytes(line).forEach((code, column) => machine.write(0x3C00 + row * 64 + column, code)));
}

test("the built-in program shows its text, counts seconds and moves the ball", () => {
    const machine = new Machine(DEMO_ROM, 3);
    machine.run(machine.clockRate * 3.5);
    const lines = machine.screenText();
    assert.match(lines[0], /EMULATOR TEST PROGRAM/);
    assert.equal(lines[13], "Seconds running: 00003");
    assert.equal(machine.screen.subarray(8 * 64, 12 * 64).filter(code => code === 191).length, 1);
});

test("typing reaches the built-in program and makes it beep", () => {
    const machine = new Machine(DEMO_ROM, 3);
    machine.run(machine.clockRate / 2);
    assert.equal(machine.sound.take(machine.cpu.clock, machine.clockRate, 48000), undefined);
    machine.keyboard.type("Hi, 1+1=2 & \"(ok)\"?");
    machine.run(machine.clockRate * 3);
    // The letters come out in lower case, since typed text presses SHIFT only for symbols.
    assert.equal(machine.screenText()[15], "hi, 1+1=2 & \"(ok)\"?");
    const samples = machine.sound.take(machine.cpu.clock, machine.clockRate, 48000)!;
    assert.ok(samples.length > 143000 && samples.length < 145000);
    assert.ok(samples.includes(1) && samples.includes(-1));
});

test("ROM and the keyboard can't be written, and RAM can", () => {
    const machine = machineWith(0x12);
    machine.write(0, 0x34);
    machine.write(0x3801, 0xFF);
    machine.write(0xFFFF, 0x56);
    assert.deepEqual([machine.read(0), machine.read(0x3801), machine.read(0xFFFF)], [0x12, 0, 0x56]);
});

test("the Model I screen makes bit 6 from the other bits, and the Model III keeps it", () => {
    const one = new Machine(new Uint8Array(0x3000), 1), three = machineWith();
    for (const machine of [one, three]) {
        [0x01, 0x41, 0x31, 0x61, 0xBF].forEach((code, i) => machine.write(0x3C00 + i, code));
    }
    assert.deepEqual([...one.screen.subarray(0, 5)], [0x41, 0x41, 0x31, 0x21, 0xBF]);
    assert.deepEqual([...three.screen.subarray(0, 5)], [0x01, 0x41, 0x31, 0x61, 0xBF]);
});

test("the timer interrupts 30 times a second on a Model III, once it is enabled", () => {
    // At 38: IN A,(EC); INC HL; EI; RET. At 0: LD SP,5000; LD HL,0; IM 1; LD A,4; OUT (E0),A; EI; JR $.
    const rom = new Uint8Array(0x3B + 3);
    rom.set([0x31, 0x00, 0x50, 0x21, 0, 0, 0xED, 0x56, 0x3E, 4, 0xD3, 0xE0, 0xFB, 0x18, 0xFE]);
    rom.set([0xDB, 0xEC, 0x23, 0xFB, 0xC9], 0x38);
    const machine = new Machine(rom, 3);
    machine.run(machine.clockRate * 2.01);
    assert.equal(machine.cpu.hl, 60);
});

test("32-column mode shows every other character", () => {
    const machine = machineWith();
    show(machine, "H E L L O");
    machine.output(0xEC, 0x04);
    assert.equal(machine.screenText()[0], "HELLO");
    machine.output(0xEC, 0x00);
    assert.equal(machine.screenText()[0], "H E L L O");
});

/** A made-up chip file: given bytes at the start of each 8K bank, and the bank's number in the rest. */
function chip(size: number, ...beginnings: number[][]): Uint8Array {
    const file = new Uint8Array(size).map((_, at) => at >> 13);
    beginnings.forEach((beginning, bank) => file.set(beginning, bank << 13));
    return file;
}
const FIRST = [0xF3, 0xAF, 0xC3, 0x74, 0x06], SECOND = [0x2D, 0x38, 0x02, 0x1E, 0x26];

test("a ROM in one file goes by its size", () => {
    assert.equal(addRomFile({}, new Uint8Array(12288)).rom?.model, 1);
    assert.equal(addRomFile({}, new Uint8Array(14336)).rom?.model, 3);
    assert.equal(addRomFile({}, new Uint8Array(16384)).rom?.bytes.length, 14336);
    assert.throws(() => addRomFile({}, new Uint8Array(8192)), /isn't a ROM/);
});

test("a Model I ROM in two files is put together, in either order", () => {
    // The first pair is as sold for 16K chips, with another ROM in the second bank.
    const pairs = [[chip(16384, FIRST), chip(16384, SECOND)], [chip(8192, FIRST), chip(4096, SECOND)]];
    for (const [first, second] of pairs) {
        assert.equal(addRomFile({}, first).rom, undefined);
        for (const files of [[first, second], [second, first]]) {
            const { rom } = files.reduce(addRomFile, {} as ReturnType<typeof addRomFile>);
            assert.equal(rom?.model, 1);
            assert.equal(rom?.bytes.length, 12288);
            assert.deepEqual([...rom!.bytes.subarray(0, 5)], FIRST);
            assert.deepEqual([...rom!.bytes.subarray(8192, 8197)], SECOND);
        }
    }
    const reversed = addRomFile({}, chip(16384, [0xF3, 0xED], FIRST));
    assert.equal(reversed.first?.[100], 1, "it looks in the second bank too");
});

test("keyboard rows combine, and a quick tap lasts long enough to be seen", () => {
    const keyboard = new Keyboard(1000);
    keyboard.press(ENTER);
    keyboard.press(strokeFor("a")!.key);
    assert.equal(keyboard.read(0x3801), 0x02);
    assert.equal(keyboard.read(0x3840), 0x01);
    assert.equal(keyboard.read(0x3841), 0x03);
    keyboard.release(ENTER);
    keyboard.advance(999);
    assert.equal(keyboard.read(0x3840), 0x01);
    keyboard.advance(1000);
    assert.equal(keyboard.read(0x3840), 0);
    assert.equal(keyboard.read(0x3801), 0x02);
});

test("a key tapped twice quickly is seen twice", () => {
    const keyboard = new Keyboard(1000), seen: number[] = [];
    for (let tap = 0; tap < 2; tap++) {
        keyboard.press(ENTER);
        keyboard.release(ENTER);
    }
    for (let clock = 0; clock <= 3000; clock += 100) {
        keyboard.advance(clock);
        const down = keyboard.read(0x3840);
        if (down !== seen[seen.length - 1]) seen.push(down);
    }
    assert.deepEqual(seen, [1, 0, 1, 0]);
    assert.equal(keyboard.busy, false);

    // The same with no time at all between letting go of a long press and the next one.
    keyboard.press(ENTER);
    keyboard.advance(9000);
    keyboard.release(ENTER);
    keyboard.press(ENTER);
    keyboard.advance(9100);
    assert.equal(keyboard.read(0x3840), 0);
    keyboard.press(ENTER);
    assert.equal(keyboard.read(0x3840), 0, "pressing again doesn't cut the gap short");
    keyboard.advance(10100);
    assert.equal(keyboard.read(0x3840), 1);
});

test("symbols use the TRS-80's own shifted keys", () => {
    assert.deepEqual(strokeFor("="), { key: strokeFor("-")!.key, shift: true });
    assert.deepEqual(strokeFor("*"), { key: strokeFor(":")!.key, shift: true });
    assert.deepEqual(strokeFor("\""), { key: strokeFor("2")!.key, shift: true });
    assert.equal(strokeFor("~"), undefined);
    assert.equal(BREAK, 6 * 8 + 2);
    assert.equal(SHIFT, 7 * 8);
});

test("sound samples are averages over their time", () => {
    const sound = new Sound();
    sound.set(50, 1);
    sound.set(150, 2);
    assert.deepEqual([...sound.take(400, 100, 1)!], [0.5, 0, -1, -1]);
    assert.equal(sound.take(500, 100, 1), undefined);
});

test("every character is drawn on a full grid", () => assert.ok(drawingsAreComplete()));

/** Taps on a keyboard at 1000 T-states a second that holds keys for 50, with a program to take them. */
function tapping(takesAfter: number) {
    const keyboard = new Keyboard(50), pressed: { clock: number; row: number; shift: boolean }[] = [];
    let clock = 0, taken = true, before = 0;
    const taps = new Taps(keyboard, () => taken, 1000, 50);
    const run = (states: number): void => {
        for (const end = clock + states; clock < end; clock += 10) {
            taps.update(clock);
            keyboard.advance(clock);
            const row = keyboard.read(0x3801);
            if (row & ~before) {
                pressed.push({ clock, row, shift: keyboard.read(0x3880) !== 0 });
                taken = false;
            }
            if (clock - (pressed[pressed.length - 1]?.clock ?? 0) >= takesAfter) taken = true;
            before = row;
        }
    };
    return { taps, keyboard, pressed, run };
}
const [A, B] = [strokeFor("A")!.key, strokeFor("B")!.key];

test("quick taps wait until a busy program has taken the one before", () => {
    const { taps, pressed, run } = tapping(2000);
    for (const key of [A, B, A]) taps.release(taps.press(key, key === B ? [SHIFT] : []));
    run(5000);
    assert.deepEqual(pressed.map(({ row }) => row), [2, 4, 2]);
    assert.deepEqual(pressed.map(({ shift }) => shift), [false, true, false]);
    assert.ok(pressed[1].clock - pressed[0].clock >= 2000);
});

test("a program that never takes keys holds up only the first tap", () => {
    const { taps, pressed, run } = tapping(Infinity);
    for (const key of [A, B, A, B]) taps.release(taps.press(key));
    run(6000);
    assert.equal(pressed.length, 4);
    assert.ok(pressed[1].clock >= 5000);
    assert.ok(pressed[3].clock - pressed[1].clock <= 250);
});

test("a key stays down while the finger is on it, also with another key", () => {
    const { taps, keyboard, run } = tapping(0);
    const first = taps.press(A);
    run(1000);
    const second = taps.press(B);
    run(200);
    assert.equal(keyboard.read(0x3801), 0x06);
    taps.release(first);
    run(200);
    assert.equal(keyboard.read(0x3801), 0x04);
    taps.release(second);
    run(200);
    assert.equal(keyboard.busy, false);
});

test("a program without a name is known by its contents", () => {
    const listing = readProgram("a.bas", bytes(LISTING)) as BasicProgram;
    const image = basicImage(listing, 0x42E9);
    const command = Uint8Array.of(0x05, 2, 0x41, 0x42, 0x01, 3, 0x00, 0x52, 0xC9, 0x02, 2, 0x00, 0x52);
    const tape = Uint8Array.of(...new Uint8Array(255), 0xA5, 0xD3, 0xD3, 0xD3, 0x41, ...image);
    assert.deepEqual(readProgram("", bytes(LISTING)), listing);
    assert.deepEqual(readProgram("", Uint8Array.of(0xFF, ...image)), listing);
    assert.deepEqual(readProgram("", tape), listing);
    assert.deepEqual(readProgram("", command), readProgram("a.cmd", command));
});

test("SHIFT stays down for two characters in a row that need it", () => {
    const keyboard = new Keyboard(100);
    const four = strokeFor("$")!.key, eight = strokeFor("(")!.key;
    keyboard.advance(0);
    keyboard.press(SHIFT);
    keyboard.press(four);
    keyboard.advance(130);
    keyboard.release(SHIFT);
    keyboard.release(four);
    keyboard.press(SHIFT);
    keyboard.press(eight);
    keyboard.advance(131);
    assert.equal(keyboard.read(0x3880), 1);
    keyboard.release(SHIFT);
    keyboard.release(eight);
    keyboard.advance(400);
    assert.equal(keyboard.busy, false);
});

// ---- BASIC ----

test("there is a word for each token from 80 to FB", () => {
    assert.equal(WORDS.length, 0xFC - 0x80);
    // Spot checks against the token list at fileformats.archiveteam.org.
    const at = (value: number): string => WORDS[value - 0x80];
    assert.deepEqual([0x80, 0xB2, 0xCD, 0xD1, 0xE5, 0xFB].map(at), ["END", "PRINT", "+", "[", "PEEK", "'"]);
});

test("words become tokens, except in strings, DATA and remarks", () => {
    assert.deepEqual([...tokenize('?"for":data for:for')],
        [0xB2, 0x22, 0x66, 0x6F, 0x72, 0x22, 0x3A, 0x88, ...bytes(" for"), 0x3A, 0x81]);
    assert.deepEqual([...tokenize('DATA "A:B",TO:END')], [0x88, ...bytes(' "A:B",TO:'), 0x80]);
    assert.deepEqual([...tokenize("CLS'FOR")], [0x84, 0x3A, 0x93, 0xFB, ...bytes("FOR")]);
    assert.deepEqual([...tokenize("INPUTA:A=INP(1)")], [0x89, ...bytes("A:A"), 0xD5, 0xDB, ...bytes("(1)")]);
    assert.deepEqual([...tokenize("IFATHEN1ELSE2")], [0x8F, 0x41, 0xCA, 0x31, 0x3A, 0x95, 0x32]);
});

const LISTING = '20 PRINT "TWO"\r\n10 CLS\r\n\r\n30 GOTO 20\r\n20 PRINT "NEW"\r\n';

test("a listing is put in order, and a repeated line replaces the first", () => {
    const program = readProgram("a.bas", bytes(LISTING)) as BasicProgram;
    assert.deepEqual(program.lines.map(line => line.number), [10, 20, 30]);
    assert.deepEqual([...program.lines[1].code], [0xB2, ...bytes(' "NEW"')]);
    assert.throws(() => readProgram("a.txt", bytes("Hello")), /line number/);
});

test("the image links each line to the next, and reads back as a tokenized file", () => {
    const program = readProgram("a.bas", bytes(LISTING)) as BasicProgram;
    const image = basicImage(program, 0x42E9);
    let at = 0;
    const numbers: number[] = [];
    while (image[at] | image[at + 1]) {
        numbers.push(image[at + 2] | image[at + 3] << 8);
        at = (image[at] | image[at + 1] << 8) - 0x42E9;
    }
    assert.deepEqual(numbers, [10, 20, 30]);
    assert.equal(at, image.length - 2);
    assert.deepEqual(readProgram("b.bas", Uint8Array.of(0xFF, ...image)), program);
});

test("the launcher answers the ROM's questions, then loads the program and types RUN", () => {
    const machine = machineWith(0x18, 0xFE); // JR $: the test plays the part of the ROM.
    const launcher = new Launcher(machine, readProgram("a.bas", bytes(LISTING)));
    machine.writeWord(0x40A4, 0x42E9);
    machine.writeWord(0x40B1, 0xFFFF);
    /** Runs until the launcher's keys are typed, and gives the rows of keys it pressed. */
    const typed = (): number[] => {
        const seen: number[] = [];
        do {
            machine.run(2000);
            const down = machine.read(0x387F);
            if (down && down !== seen[seen.length - 1]) seen.push(down);
        } while (machine.keyboard.busy);
        return seen;
    };
    const enter = 0x01;

    launcher.update();
    assert.equal(machine.keyboard.busy, false);
    show(machine, "CASS?");
    launcher.update();
    assert.deepEqual(typed(), [enter]);
    launcher.update();
    assert.equal(machine.keyboard.busy, false, "it answers a question once");
    show(machine, "CASS?", "MEMORY SIZE? _");
    launcher.update();
    assert.deepEqual(typed(), [enter]);
    show(machine, "CASS?", "MEMORY SIZE?", "", "READY", ">_");
    launcher.update();
    assert.ok(launcher.done);
    assert.equal(machine.readWord(0x40F9), 0x42E9 + basicImage(readProgram("a.bas", bytes(LISTING)) as BasicProgram, 0).length);
    assert.equal(machine.read(0x42E9 + 4), 0x84);
    // R, U and N are bits 2, 5 and 6 of their rows, and ENTER is bit 0 of its own.
    assert.deepEqual(typed(), [0x04, 0x20, 0x40, enter]);
});

test("a program that doesn't fit is refused", () => {
    const machine = machineWith(0x18, 0xFE);
    machine.writeWord(0x40A4, 0x42E9);
    machine.writeWord(0x40B1, 0x4300);
    show(machine, "READY", ">");
    assert.throws(() => new Launcher(machine, readProgram("a.bas", bytes(LISTING))).update(), /too big/);
});

test("a /CMD file loads at its addresses and starts", () => {
    const full = new Array(256).fill(7);
    const file = Uint8Array.of(5, 2, 0x41, 0x42, 1, 4, 0x00, 0x60, 0x18, 0xFE, 1, 2, 0x00, 0x70, ...full, 2, 2, 0x00, 0x60);
    const machine = machineWith(0x18, 0xFE);
    show(machine, "READY", ">");
    new Launcher(machine, readProgram("game.cmd", file)).update();
    machine.run(1000);
    assert.equal(machine.cpu.pc, 0x6000);
    assert.deepEqual([machine.read(0x7000), machine.read(0x70FF), machine.read(0x7100)], [7, 7, 0]);
    assert.throws(() => readProgram("game.cmd", file.slice(0, 40)), /cut short/);
});

test("a disk program that looks for a file is told there isn't one", () => {
    // CALL 4424; LD (6100),A; JR $: opens a file and keeps the answer.
    const file = Uint8Array.of(1, 10, 0x00, 0x60, 0xCD, 0x24, 0x44, 0x32, 0x00, 0x61, 0x18, 0xFE, 2, 2, 0x00, 0x60);
    const machine = machineWith(0x18, 0xFE);
    machine.cpu.sp = 0x7000;
    show(machine, "READY", ">");
    new Launcher(machine, readProgram("game.cmd", file)).update();
    machine.run(1000);
    assert.equal(machine.read(0x6100), 0x18);
    assert.equal(machine.cpu.pc, 0x6006);
});

test("a disk program can turn interrupts on", () => {
    // The ROM's own part: JP 4012 at 38. The program: EI; INC HL; JR back to INC HL.
    const rom = new Uint8Array(0x3000);
    rom.set([0x18, 0xFE]);
    rom.set([0xC3, 0x12, 0x40], 0x38);
    const machine = new Machine(rom, 1);
    machine.cpu.sp = 0x7000;
    machine.cpu.interruptMode = 1;
    machine.run(machine.clockRate / 10);
    show(machine, "READY", ">");
    const file = Uint8Array.of(1, 6, 0x00, 0x60, 0xFB, 0x23, 0x18, 0xFD, 2, 2, 0x00, 0x60);
    new Launcher(machine, readProgram("game.cmd", file)).update();
    machine.cpu.hl = 0;
    machine.run(18 * 1000);
    assert.ok(machine.cpu.hl > 900, "it gets on with its work between interrupts");
});

test("a machine-language cassette is read, and a damaged one refused", () => {
    const tape = Uint8Array.of(0, 0, 0xA5, 0x55, ...bytes("GAME  "), 0x3C, 2, 0x00, 0x60, 0x18, 0xFE, 0x76, 0x78, 0x00, 0x60);
    assert.deepEqual(readProgram("game.cas", tape),
        { kind: "machine", blocks: [{ address: 0x6000, bytes: Uint8Array.of(0x18, 0xFE) }], start: 0x6000, fromDisk: false });
    tape[14] ^= 1;
    assert.throws(() => readProgram("game.cas", tape), /damaged/);
    assert.throws(() => readProgram("game.cas", bytes("RIFF")), /this kind/);
});

test("a BASIC cassette is read", () => {
    const program = readProgram("a.bas", bytes(LISTING)) as BasicProgram;
    const tape = Uint8Array.of(0, 0, 0xA5, 0xD3, 0xD3, 0xD3, 0x41, ...basicImage(program, 0x42E9));
    assert.deepEqual(readProgram("a.cas", tape), program);
});

test("a Model III ROM can come in a MODELA/III file, and other programs aren't ROMs", () => {
    const parts = [5, 2, 0x4D, 0x41, 1, 4, 0x00, 0x00, 0xF3, 0x76, 1, 3, 0xFF, 0x37, 0x99, 2, 2, 0x15, 0x30];
    const { rom } = addRomFile({}, Uint8Array.from(parts));
    assert.equal(rom?.model, 3);
    assert.deepEqual([rom?.bytes.length, rom?.bytes[0], rom?.bytes[1], rom?.bytes[2], rom?.bytes[0x37FF]], [0x3800, 0xF3, 0x76, 0xFF, 0x99]);
    assert.throws(() => addRomFile({}, Uint8Array.of(1, 3, 0x00, 0x60, 0x76, 2, 2, 0x00, 0x60)), /isn't a ROM/);
});

test("a Model III ROM isn't mistaken for a Model I chip, whose start it has in it", () => {
    for (const size of [0x3800, 0x4000]) {
        const file = new Uint8Array(size);
        file.set([0xF3, 0x3E]);
        file.set([0x2D, 0x38, 0x02, 0x1E, 0x26], 0x2000);
        const { rom } = addRomFile({}, file);
        assert.deepEqual([rom?.model, rom?.bytes.length], [3, 0x3800]);
    }
});

test("a file of two versions of the second chip isn't a Model III ROM", () => {
    const file = new Uint8Array(0x4000);
    file.set([0x2D, 0x38, 0x02, 0x1E, 0x26], 0x2000);
    assert.ok(addRomFile({}, file).second);
});
