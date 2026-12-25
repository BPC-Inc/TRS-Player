/*
 * The computer around the processor: a Model I or III with 4K to 48K of memory, or a Model 4 with 128K,
 * with or without disk drives.
 * By Steve Brown of 80retro.com with a solid assist from Claude.
 * Copyright (C) 2026 Steve Brown. MIT License.
 *
 * Written from Radio Shack's TRS-80 Technical Manual (1978), Model III service manual and
 * Model 4 Technical Reference Manual, and the port and memory lists at trs-80.com.
 */
import { Disk } from "./disk";
import { DiskController } from "./disk-controller";
import { Keyboard } from "./keyboard";
import { Model4Memory } from "./model-4-memory";
import { Sound } from "./sound";
import { Bus, Z80 } from "./z80";

export type Model = 1 | 3 | 4;

interface Hardware {
    clockRate: number;
    romSize: number;
    /** Timer interrupts per second. */
    timerRate: number;
}

const HARDWARE: Record<Model, Hardware> = {
    1: { clockRate: 1_774_080, romSize: 0x3000, timerRate: 40 },
    3: { clockRate: 2_027_520, romSize: 0x3800, timerRate: 30 },
    // At its full speed. It starts at half of it, as a Model III, and its timer slows down too.
    4: { clockRate: 4_055_040, romSize: 0x3800, timerRate: 60 },
};

/** The characters on a whole screen. */
export interface ScreenSize {
    columns: number;
    rows: number;
}
const SMALL_SCREEN: ScreenSize = { columns: 64, rows: 16 }, LARGE_SCREEN: ScreenSize = { columns: 80, rows: 24 };
const KEYBOARD = 0x3800, VIDEO = 0x3C00, RAM = 0x4000;
/** Bit of the Model III interrupt latch that belongs to the timer. */
const TIMER_BIT = 0x04;
/** Bits of port E4 on the Model III, where 0 marks what is asking for attention. */
const DISK_BIT = 0x80, MOTOR_BIT = 0x40;
/** The longest that the Model III's disk circuit holds up the processor, in seconds. */
const LONGEST_WAIT = 1024e-6;
/** What selects each drive. */
const DRIVE_BITS = [1, 2, 4, 8];
/** The two registers of the Model 4's screen chip that hold where in its memory the screen starts. */
const START_HIGH = 12, START_LOW = 13;
/** What a printer that is switched on and ready reports. What it is sent is thrown away. */
const PRINTER_READY = 0x30;
/** What an address or port reads as when nothing is connected to it. */
const NOTHING = 0xFF;
/**
 * How long a key stays down at least, in seconds. The BASIC that comes with a disk system can
 * take longer to look for a key, and doesn't remember one that came and went.
 */
const KEY_TIME = 0.05, DISK_KEY_TIME = 0.1;
/** How often the keyboard is brought up to date, in T-states. */
const SLICE = 2000;

export class Machine implements Bus {
    readonly cpu = new Z80(this);
    /** On a Model 4 this is all of its memory, where the first 64K are what a program sees at first. */
    readonly memory: Uint8Array;
    readonly keyboard: Keyboard;
    readonly sound = new Sound();
    /** How much the processor's clock counts in a second. A Model 4 at half speed counts double. */
    readonly clockRate: number;
    /** Whether the screen shows half as many characters a line, twice as wide. */
    wide = false;
    /** Goes up whenever the screen changes. */
    screenVersion = 0;
    private readonly hardware: Hardware;
    private modeLatch = 0;
    private interruptMask = 0;
    private timerPending = false;
    private nextTimer: number;
    /** Where memory ends, and nothing is connected beyond. */
    private readonly memoryEnd: number;
    /** What can interrupt a Model III even with interrupts off, and whether it is doing so. */
    private urgentMask = 0;
    private urgent = false;
    private readonly diskController?: DiskController;
    private readonly model4?: Model4Memory;
    /** Whether a Model 4 runs at its full speed. The others have only one. */
    private isFast: boolean;
    /** How long the disk circuit has held up the processor, on its clock. */
    private heldUp = 0;
    private screenRegister = 0;
    private screenStart = 0;

    /**
     * @param disks what is in each drive, or nothing for a computer that has no drives
     * @param memoryBytes how much memory programs have, up to 48K. A Model 4 always has its 128K.
     */
    constructor(rom: Uint8Array, readonly model: Model, disks?: (Disk | undefined)[], memoryBytes = 0xC000) {
        this.memoryEnd = RAM + memoryBytes;
        this.hardware = HARDWARE[model];
        this.clockRate = this.hardware.clockRate;
        this.keyboard = new Keyboard(this.clockRate * (disks ? DISK_KEY_TIME : KEY_TIME));
        this.isFast = model !== 4;
        this.nextTimer = this.timerPeriod;
        if (disks) {
            this.diskController = new DiskController(model === 1 ? 1771 : 1793, this.clockRate);
            disks.forEach((disk, drive) => this.insert(drive, disk));
        }
        if (model === 4) {
            this.model4 = new Model4Memory(rom);
            this.memory = this.model4.bytes;
            return;
        }
        this.memory = new Uint8Array(0x10000);
        this.memory.fill(NOTHING, 0, RAM);
        this.memory.set(rom.subarray(0, this.hardware.romSize));
        this.memory.fill(0x20, VIDEO, RAM);
        this.memory.fill(NOTHING, this.memoryEnd);
    }

    /** Whether there are drives, which only a restart can add. */
    get hasDrives(): boolean {
        return this.diskController !== undefined;
    }

    /** Whether a program can use the ROM. A Model 4 system puts memory in its place. */
    get showsRom(): boolean {
        return this.model4?.showsRom ?? true;
    }

    private get timerPeriod(): number {
        return this.clockRate / this.hardware.timerRate * (this.isFast ? 1 : 2);
    }

    /** Whether a program is using a disk, or was in the last so many seconds. */
    usedDisksWithin(seconds: number): boolean {
        return this.diskController?.usedWithin(seconds) ?? false;
    }

    insert(drive: number, disk: Disk | undefined): void {
        if (this.diskController) this.diskController.disks[drive] = disk;
    }

    /** Runs for a number of T-states, give or take an instruction. */
    run(states: number): void {
        const end = this.cpu.clock + states;
        while (this.cpu.clock < end) {
            const sliceEnd = Math.min(end, this.cpu.clock + SLICE);
            this.keyboard.advance(this.cpu.clock);
            while (this.cpu.clock < sliceEnd) {
                if (this.cpu.clock >= this.nextTimer) {
                    this.nextTimer += this.timerPeriod;
                    this.timerPending = true;
                    this.updateInterrupt();
                }
                if (this.diskController) this.updateDisks(this.diskController);
                if (this.isFast) this.cpu.step();
                else this.stepSlowly();
            }
        }
    }

    /** Runs an instruction at half speed. */
    private stepSlowly(): void {
        const start = this.cpu.clock;
        this.heldUp = 0;
        this.cpu.step();
        this.cpu.clock += this.cpu.clock - start - this.heldUp;
    }

    private updateInterrupt(): void {
        this.cpu.irq = this.model === 1 ? this.timerPending || (this.diskController?.interrupt ?? false)
            : this.timerPending && (this.interruptMask & TIMER_BIT) !== 0;
    }

    /** Brings the drives up to the processor's time and passes on their interrupts. */
    private updateDisks(disks: DiskController): void {
        disks.advance(this.cpu.clock);
        if (this.model === 1) {
            this.updateInterrupt();
            return;
        }
        const urgent = (~this.urgentStatus(disks) & this.urgentMask) !== 0;
        if (urgent && !this.urgent) this.cpu.nmi();
        this.urgent = urgent;
    }

    private urgentStatus(disks: DiskController): number {
        return NOTHING & ~(disks.interrupt ? DISK_BIT : 0) & ~(disks.motorOn ? 0 : MOTOR_BIT);
    }

    private readDisks(disks: DiskController, register: number): number {
        this.updateDisks(disks);
        const value = register === 0 ? disks.readStatus() : register === 1 ? disks.readTrack()
            : register === 2 ? disks.readSector() : disks.readData();
        this.updateDisks(disks);
        return value;
    }

    private writeDisks(disks: DiskController, register: number, value: number): void {
        this.updateDisks(disks);
        if (register === 0) disks.writeCommand(value);
        else if (register === 1) disks.writeTrack(value);
        else if (register === 2) disks.writeSector(value);
        else disks.writeData(value);
        this.updateDisks(disks);
    }

    /** Selects a drive the way a Model III program does, which may stop the processor for a while. */
    private selectDrive(disks: DiskController, value: number): void {
        this.updateDisks(disks);
        disks.select(DRIVE_BITS.indexOf(value & 0x0F), value >> 4 & 1, (value & 0x80) !== 0);
        if (value & 0x40) {
            // Until the controller wants a byte moved or is done, so that no byte is missed.
            const start = this.cpu.clock, end = start + LONGEST_WAIT * this.clockRate;
            while (!disks.request && !disks.interrupt && this.cpu.clock < end) {
                this.cpu.clock++;
                disks.advance(this.cpu.clock);
            }
            this.heldUp += this.cpu.clock - start;
        }
        this.updateDisks(disks);
    }

    private acknowledgeTimer(): void {
        this.timerPending = false;
        this.updateInterrupt();
    }

    private setWide(wide: boolean): void {
        if (wide !== this.wide) this.screenVersion++;
        this.wide = wide;
    }

    /** Takes a value written to the Model 4's port 84, which arranges its memory and screen. */
    private chooseModel4Options(memory: Model4Memory, value: number): void {
        const { isLarge, canInvert } = memory;
        memory.choose(value);
        if (memory.isLarge !== isLarge || memory.canInvert !== canInvert) this.screenVersion++;
    }

    private writeScreenChip(value: number): void {
        const start = this.screenRegister === START_HIGH ? value << 8 | this.screenStart & 0xFF
            : this.screenRegister === START_LOW ? this.screenStart & 0xFF00 | value : this.screenStart;
        if (start !== this.screenStart) this.screenVersion++;
        this.screenStart = start;
    }

    // ---- Memory ----

    read(address: number): number {
        if (this.model4) return this.model4.read(address) ?? this.keyboard.read(address);
        if (address >= VIDEO || address < this.hardware.romSize) return this.memory[address];
        if (address >= KEYBOARD) return this.keyboard.read(address);
        // Only a Model I gets here: its other devices are at 37E0-37FF.
        if (address >= 0x37E0 && address < 0x37E4) {
            const status = (this.timerPending ? 0x80 : 0) | (this.diskController?.interrupt ? 0x40 : 0);
            this.acknowledgeTimer();
            return status;
        }
        if (address >= 0x37E8 && address < 0x37EC) return PRINTER_READY;
        if (address >= 0x37EC && address < 0x37F0 && this.diskController) return this.readDisks(this.diskController, address & 3);
        return NOTHING;
    }

    write(address: number, value: number): void {
        if (this.model4) {
            if (this.model4.write(address, value)) this.screenVersion++;
        } else if (address >= RAM) {
            if (address < this.memoryEnd) this.memory[address] = value;
        } else if (address >= VIDEO) {
            if (this.model === 1) {
                // The Model I has no memory chip for bit 6 of the screen. It is made from
                // bits 5 and 7, and its ROM relies on that to show capital letters.
                value = value & 0xBF | (value & 0xA0 ? 0 : 0x40);
            }
            if (this.memory[address] !== value) {
                this.memory[address] = value;
                this.screenVersion++;
            }
        } else if (this.model === 1 && this.diskController) {
            if (address >= 0x37E0 && address < 0x37E4) {
                this.updateDisks(this.diskController);
                // Two-sided drives use the fourth drive's wire to choose the side.
                const isSide = (value & 0x08) !== 0 && (value & 0x07) !== 0;
                this.diskController.select(DRIVE_BITS.indexOf(isSide ? value & 0x07 : value & 0x0F), isSide ? 1 : 0, false);
            } else if (address >= 0x37EC && address < 0x37F0) {
                this.writeDisks(this.diskController, address & 3, value);
            }
        }
    }

    // ---- Ports ----

    input(port: number): number {
        port &= 0xFF;
        if (this.model === 1) {
            return port === 0xFF ? (this.wide ? 0x3F : 0x7F) : NOTHING;
        }
        if (port >= 0xE0 && port < 0xE4) {
            // A 0 bit marks the device that is interrupting.
            return this.timerPending ? NOTHING & ~TIMER_BIT : NOTHING;
        }
        if (port >= 0xE4 && port < 0xE8 && this.diskController) {
            this.updateDisks(this.diskController);
            return this.urgentStatus(this.diskController);
        }
        if (port >= 0xF0 && port < 0xF4 && this.diskController) return this.readDisks(this.diskController, port & 3);
        if (port >= 0xEC && port < 0xF0) {
            this.acknowledgeTimer();
            return NOTHING;
        }
        if (port >= 0xF8 && port < 0xFC) return PRINTER_READY;
        // The mode latch reads back here. Bits 7 and 0 are cassette input, which is silent.
        if (port >= 0xFC) return this.modeLatch & 0x7E;
        return NOTHING;
    }

    output(port: number, value: number): void {
        port &= 0xFF;
        if (this.model === 1) {
            if (port === 0xFF) {
                this.setWide((value & 0x08) !== 0);
                this.sound.set(this.cpu.clock, value);
            }
        } else if (port >= 0xE0 && port < 0xE4) {
            this.interruptMask = value;
            this.updateInterrupt();
        } else if (port >= 0xE4 && port < 0xE8) {
            this.urgentMask = value & (DISK_BIT | MOTOR_BIT);
        } else if (port >= 0xF0 && port < 0xF4 && this.diskController) {
            this.writeDisks(this.diskController, port & 3, value);
        } else if (port >= 0xF4 && port < 0xF8 && this.diskController) {
            this.selectDrive(this.diskController, value);
        } else if (port >= 0xEC && port < 0xF0) {
            this.modeLatch = value;
            this.setWide((value & 0x04) !== 0);
            if (this.model4) this.isFast = (value & 0x40) !== 0;
        } else if (port >= 0xFC) {
            this.sound.set(this.cpu.clock, value);
        } else if (this.model4) {
            this.outputModel4(this.model4, port, value);
        }
    }

    /** The ports that only a Model 4 has. */
    private outputModel4(memory: Model4Memory, port: number, value: number): void {
        if (port >= 0x84 && port < 0x88) {
            this.chooseModel4Options(memory, value);
        } else if (port >= 0x88 && port < 0x8C) {
            if (port & 1) this.writeScreenChip(value);
            else this.screenRegister = value;
        } else if (port >= 0x90 && port < 0x94) {
            this.sound.set(this.cpu.clock, value & 1);
        }
    }

    // ---- For the code that drives the machine ----

    readWord(address: number): number {
        return this.memory[address] | this.memory[address + 1] << 8;
    }

    writeWord(address: number, value: number): void {
        this.memory[address] = value;
        this.memory[address + 1] = value >> 8;
    }

    get screenSize(): ScreenSize {
        return this.model4?.isLarge ? LARGE_SCREEN : SMALL_SCREEN;
    }

    /** Whether bit 7 of a character on the screen swaps light and dark. */
    get canInvert(): boolean {
        return this.model4?.canInvert ?? false;
    }

    /** The character codes on the screen, line by line. */
    get screen(): Uint8Array {
        const { columns, rows } = this.screenSize;
        return this.model4?.screen(this.screenStart % 0x800, columns * rows) ?? this.memory.subarray(VIDEO, RAM);
    }

    /** The lines of the screen as text, without spaces at their ends. */
    screenText(): string[] {
        const { columns, rows } = this.screenSize, { screen } = this;
        const lines: string[] = [];
        for (let row = 0; row < rows; row++) {
            const codes = screen.subarray(row * columns, (row + 1) * columns);
            const visible = this.wide ? codes.filter((_, column) => column % 2 === 0) : codes;
            lines.push(String.fromCharCode(...visible).trimEnd());
        }
        return lines;
    }
}
