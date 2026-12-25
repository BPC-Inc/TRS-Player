/*
 * Starts a program the way a person would: waits for the ROM's questions and answers them,
 * then puts the program in memory and runs it.
 * By Steve Brown of 80retro.com with a solid assist from Claude.
 * Copyright (C) 2026 Steve Brown. MIT License.
 */
import { Machine } from "./machine";
import { basicImage, Program } from "./program";

// Where BASIC keeps the addresses of things.
const PROGRAM_START = 0x40A4, MEMORY_TOP = 0x40B1;
/** Simple variables, arrays, and the free memory after them. */
const AFTER_PROGRAM = [0x40F9, 0x40FB, 0x40FD];
/** Where the ROM ends on a Model 4. Its own programs have memory there. */
const KEYBOARD = 0x3800;
/** Where BASIC keeps a key pressed while a program runs, until INKEY$ or INPUT takes it. */
const WAITING_KEY = 0x4099;
/** Memory BASIC needs above a program for its stack and at least a few variables. */
const ROOM_TO_RUN = 256;

/**
 * Where the Model I disk systems have their file routines: FSPEC, INIT, OPEN, CLOSE, KILL,
 * LOAD, RUN, READ, WRITE and VERIFY, REWIND, POSITION, back up, and go to the end.
 */
const DISK_CALLS = [0x441C, 0x4420, 0x4424, 0x4428, 0x442C, 0x4430, 0x4433, 0x4436, 0x4439, 0x443C,
    0x443F, 0x4442, 0x4445, 0x4448];
/** LD A,18H; OR A; RET: the answer "file not found". */
const NO_FILE = [0x3E, 0x18, 0xB7, 0xC9], NO_FILE_ADDRESS = 0x4480;
/** Where the Model I ROM passes interrupts on. BASIC alone leaves them off and has no use for it. */
const INTERRUPT_CALL = 0x4012;
/** PUSH AF; LD A,(37E0H); POP AF; EI; RET: tells the timer it was heard, and carries on. */
const HEAR_TIMER = [0xF5, 0x3A, 0xE0, 0x37, 0xF1, 0xFB, 0xC9], HEAR_TIMER_ADDRESS = 0x4488;

const jumpTo = (address: number): number[] => [0xC3, address & 0xFF, address >> 8];

/** Whether BASIC is waiting for a command. */
export function isAtPrompt(machine: Machine): boolean {
    const lines = machine.screenText().filter(line => line);
    return /^>[^A-Z0-9]*$/i.test(lines[lines.length - 1] ?? "") && lines.some(line => /^READY/i.test(line));
}

/** Whether BASIC has no key waiting that the running program hasn't asked for yet. A Model 4 system isn't asked. */
export function hasTakenKey(machine: Machine): boolean {
    return !machine.showsRom || machine.read(WAITING_KEY) === 0;
}

export class Launcher {
    private answered = "";
    done = false;

    constructor(private readonly machine: Machine, private readonly program?: Program) {}

    /** Call this between runs of the machine until done. Throws if the program doesn't fit. */
    update(): void {
        if (this.done || this.machine.keyboard.busy) return;
        const lines = this.machine.screenText().filter(line => line);
        const last = lines[lines.length - 1] ?? "";
        const question = /^(CASS|MEM(?:ORY)? SIZE) ?\?/i.exec(last);
        if (question) {
            if (this.answered !== question[0]) this.machine.keyboard.type("\n");
            this.answered = question[0];
        } else if (isAtPrompt(this.machine)) {
            this.done = true;
            if (this.program) this.start(this.program);
        }
    }

    private start(program: Program): void {
        const machine = this.machine;
        if (program.kind === "machine") {
            if (program.blocks.some(({ address }) => address < KEYBOARD) && machine.model === 4) {
                throw new Error("This program needs a Model 4 system, such as LS-DOS 6. Put it on a disk that starts one.");
            }
            if (program.fromDisk) this.standInForDisk();
            for (const { address, bytes } of program.blocks) {
                bytes.forEach((byte, i) => machine.write((address + i) & 0xFFFF, byte));
            }
            machine.cpu.halted = false;
            machine.cpu.pc = program.start;
            return;
        }
        const start = machine.readWord(PROGRAM_START);
        const image = basicImage(program, start), end = start + image.length;
        if (end + ROOM_TO_RUN > machine.readWord(MEMORY_TOP)) {
            throw new Error("This program is too big for the computer's memory.");
        }
        machine.memory.set(image, start);
        for (const pointer of AFTER_PROGRAM) machine.writeWord(pointer, end);
        machine.keyboard.type("RUN\n");
    }

    /**
     * A /CMD program expects a disk system in memory. Without one, a call to it would run
     * into whatever is there, so make each file routine report that there is no such file.
     * The program may also turn interrupts on, which a Model I needs a disk system to handle.
     */
    private standInForDisk(): void {
        const memory = this.machine.memory;
        for (const address of DISK_CALLS) memory.set(jumpTo(NO_FILE_ADDRESS), address);
        memory.set(NO_FILE, NO_FILE_ADDRESS);
        if (this.machine.model === 1) {
            memory.set(jumpTo(HEAR_TIMER_ADDRESS), INTERRUPT_CALL);
            memory.set(HEAR_TIMER, HEAR_TIMER_ADDRESS);
        }
    }
}
