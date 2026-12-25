/*
 * The floppy disk controller and drives: a Western Digital FD1771 in the Model I's expansion
 * interface, or an FD1793 in the Model III.
 * By Steve Brown of 80retro.com with a solid assist from Claude.
 * Copyright (C) 2026 Steve Brown. MIT License.
 *
 * Written from Western Digital's descriptions of the two chips. The disk turns with the
 * processor's clock, so a program that is late for a byte loses it, as on the real machine.
 */
import { Disk, MOST_TRACKS, SectorHeader, Track, TrackWriter } from "./disk";

export const DRIVES = 4;
export type Chip = 1771 | 1793;

/**
 * Drives are meant to make 5 turns a second, but none does exactly. That matters: the timer
 * interrupts a program 30 or 40 times a second, so with 5 turns an interrupt that made it miss a
 * byte would come at the same place every time it tried again.
 */
const TURNS_PER_SECOND = 4.96;
/** How long the motors run after a program last selected a drive, in seconds. */
const MOTOR_TIME = 3;
/** Part of a turn for which the disk's index hole is seen. */
const INDEX_HOLE = 0.02;
/** Turns after which the controller gives up looking for a sector. */
const PATIENCE = 5;
/** Seconds the head takes to settle, before a command that checks where it is. */
const SETTLE = 0.015;
/** The shortest time a command takes, in seconds. */
const SHORTEST = 50e-6;
/** Seconds from one track to the next, for each value of a command's low two bits. */
const STEP_TIMES: Record<Chip, number[]> = {
    1771: [0.012, 0.012, 0.020, 0.040],
    1793: [0.006, 0.012, 0.020, 0.030],
};

/** Bits of the status register. Some mean something else after a command that moves the head. */
const BUSY = 0x01, INDEX = 0x02, REQUEST = 0x02, AT_TRACK_0 = 0x04, LOST = 0x04, BAD_CRC = 0x08,
    NOT_FOUND = 0x10, HEAD_LOADED = 0x20, WRITE_FAULT = 0x20, WRITE_PROTECTED = 0x40, NOT_READY = 0x80;

/** Bytes from the end of a header to the data mark that the controller itself writes. */
const MARK_AFTER = { single: 17, double: 37 };
const HEADER_LENGTH = 7;

export class DiskController {
    readonly disks: (Disk | undefined)[] = new Array(DRIVES).fill(undefined);
    /** When something happens next, in T-states. */
    next = Infinity;
    /** Whether the controller is asking for the program's attention because a command ended. */
    interrupt = false;
    /** Whether a byte is waiting to be read, or wanted. */
    request = false;
    private happening: () => void = () => undefined;
    private now = 0;
    private readonly heads: number[] = new Array(DRIVES).fill(0);
    private drive = -1;
    private side = 0;
    private double = false;
    private selectedAt = -Infinity;
    private busy = false;
    private errors = 0;
    /** Whether the last command was one that moves the head. */
    private moved = true;
    private headLoaded = false;
    /** Which way the head last went: 1 is toward the middle of the disk. */
    private direction = 1;
    private track = 0;
    private sector = 0;
    private data = 0;
    private readonly turn: number;

    constructor(private readonly chip: Chip, private readonly clockRate: number) {
        this.turn = clockRate / TURNS_PER_SECOND;
    }

    /** Brings the controller up to a time. */
    advance(clock: number): void {
        while (this.next <= clock) {
            this.now = Math.max(this.now, this.next);
            this.next = Infinity;
            this.happening();
        }
        this.now = Math.max(this.now, clock);
    }

    /** @param drive the drive to select, or -1 for none */
    select(drive: number, side: number, double: boolean): void {
        this.drive = drive;
        this.side = side;
        this.double = double;
        this.selectedAt = this.now;
    }

    get motorOn(): boolean {
        return this.selectedWithin(MOTOR_TIME);
    }

    /** Whether a program is using a disk, or was in the last so many seconds. */
    usedWithin(seconds: number): boolean {
        return this.motorOn && (this.busy || this.selectedWithin(seconds));
    }

    private selectedWithin(seconds: number): boolean {
        return this.now < this.selectedAt + seconds * this.clockRate;
    }

    // ---- Registers ----

    readStatus(): number {
        this.interrupt = false;
        let status = this.errors | (this.busy ? BUSY : 0) | (this.motorOn && this.drive >= 0 ? 0 : NOT_READY);
        if (!this.moved) return status | (this.request ? REQUEST : 0);
        if (this.disk && this.now % this.turn < this.turn * INDEX_HOLE) status |= INDEX;
        if (this.disk?.writeProtected) status |= WRITE_PROTECTED;
        if (this.drive >= 0 && this.heads[this.drive] === 0) status |= AT_TRACK_0;
        if (this.headLoaded && this.motorOn) status |= HEAD_LOADED;
        return status;
    }

    readTrack(): number {
        return this.track;
    }

    readSector(): number {
        return this.sector;
    }

    readData(): number {
        this.request = false;
        return this.data;
    }

    writeTrack(value: number): void {
        this.track = value;
    }

    writeSector(value: number): void {
        this.sector = value;
    }

    writeData(value: number): void {
        this.request = false;
        this.data = value;
    }

    writeCommand(command: number): void {
        this.interrupt = false;
        if (command >> 4 === 0xD) {
            this.stop(command);
            return;
        }
        if (this.busy) return;
        this.busy = true;
        this.request = false;
        this.errors = 0;
        this.moved = command < 0x80;
        if (this.moved) {
            this.move(command);
            return;
        }
        this.headLoaded = true;
        if (!this.motorOn || this.drive < 0) {
            this.in(SHORTEST, () => this.finish());
            return;
        }
        this.in(command & 0x04 ? SETTLE : SHORTEST, () => {
            switch (command >> 4) {
                case 0x8: case 0x9: this.readSectors(command); break;
                case 0xA: case 0xB: this.writeSectors(command); break;
                case 0xC: this.readHeader(); break;
                case 0xE: this.readWholeTrack(); break;
                case 0xF: this.writeWholeTrack(); break;
            }
        });
    }

    // ---- Time ----

    private at(clock: number, happening: () => void): void {
        this.next = clock;
        this.happening = happening;
    }

    private in(seconds: number, happening: () => void): void {
        this.at(this.now + seconds * this.clockRate, happening);
    }

    private finish(errors = 0): void {
        this.errors |= errors;
        this.busy = false;
        this.interrupt = true;
        this.next = Infinity;
    }

    private stop(command: number): void {
        this.next = Infinity;
        this.request = false;
        if (!this.busy) {
            this.moved = true;
            this.errors = 0;
        }
        this.busy = false;
        if (command & 0x08) this.interrupt = true;
        else if (command & 0x04 && this.disk) this.at(this.nextIndex(), () => { this.interrupt = true; });
    }

    // ---- What is under the head ----

    private get disk(): Disk | undefined {
        return this.motorOn ? this.disks[this.drive] : undefined;
    }

    private get underHead(): Track | undefined {
        return this.disk?.track(this.heads[this.drive], this.side);
    }

    private nextIndex(): number {
        return (Math.floor(this.now / this.turn) + 1) * this.turn;
    }

    /** When a place on the track next comes to the head. */
    private whenAt(place: number, track: Track): number {
        const time = Math.floor(this.now / this.turn) * this.turn + place * this.turn / track.length;
        return time >= this.now ? time : time + this.turn;
    }

    /**
     * Waits for a sector header and calls back as its mark passes, with that time. If it never
     * comes the command fails, or goes on forever if there is no disk turning to count.
     */
    private find(isWanted: (header: SectorHeader) => boolean, found: (track: Track, header: SectorHeader, time: number) => void): void {
        if (!this.disk) return;
        const track = this.underHead;
        const candidates = (track?.headers() ?? []).filter(header => header.double === this.double && isWanted(header));
        const good = candidates.filter(({ crcIsGood }) => crcIsGood);
        if (candidates.length > good.length) this.errors |= BAD_CRC;
        if (!track || !good.length) {
            this.at(this.now + PATIENCE * this.turn, () => this.finish(NOT_FOUND));
            return;
        }
        const first = good.map(header => ({ header, time: this.whenAt(header.at, track) }))
            .reduce((a, b) => b.time < a.time ? b : a);
        this.at(first.time, () => {
            this.errors &= ~BAD_CRC;
            found(track, first.header, first.time);
        });
    }

    // ---- Moving the head ----

    private move(command: number): void {
        const stepTime = STEP_TIMES[this.chip][command & 3];
        const verify = (command & 0x04) !== 0;
        const head = this.drive < 0 ? 0 : this.heads[this.drive];
        const kind = command >> 5;
        let steps: number, track = this.track;
        if (command < 0x10) {
            steps = -head;
            track = 0;
        } else if (command < 0x20) {
            steps = this.data - track;
            track = this.data;
        } else {
            if (kind === 2) this.direction = 1;
            if (kind === 3) this.direction = -1;
            steps = this.direction;
            if (command & 0x10) track = track + steps & 0xFF;
        }
        this.headLoaded = (command & 0x08) !== 0 || verify;
        this.in(Math.max(SHORTEST, Math.abs(steps) * stepTime) + (verify ? SETTLE : 0), () => {
            if (this.drive >= 0) this.heads[this.drive] = Math.min(MOST_TRACKS - 1, Math.max(0, head + steps));
            this.track = track;
            if (verify) this.find(header => header.track === this.track, () => this.finish());
            else this.finish();
        });
    }

    // ---- Sectors ----

    private isWanted(header: SectorHeader, command: number): boolean {
        if (header.track !== this.track || header.sector !== this.sector) return false;
        return this.chip === 1771 || !(command & 0x02) || header.side === (command >> 3 & 1);
    }

    private sizeOf(header: SectorHeader, command: number): number {
        // The older chip can also have sectors of any multiple of 16 bytes.
        if (this.chip === 1771 && !(command & 0x08)) return (header.sizeCode || 256) * 16;
        return 128 << (header.sizeCode & 3);
    }

    private readSectors(command: number): void {
        this.find(header => this.isWanted(header, command), (track, header, time) => {
            const mark = track.findMark(header);
            if (mark === undefined) {
                this.at(this.now + PATIENCE * this.turn, () => this.finish(NOT_FOUND));
                return;
            }
            const step = track.step(header.double), size = this.sizeOf(header, command);
            const byteTime = step * this.turn / track.length;
            const markTime = time + (mark - header.at) * this.turn / track.length;
            this.errors = this.errors & LOST | this.recordType(track.read(mark));
            this.deliver(size, i => track.read(mark + (i + 1) * step), markTime, byteTime, () => {
                if (!track.crcIsGood(mark, size + 1, header.double)) this.finish(BAD_CRC);
                else if (command & 0x10) {
                    this.sector = this.sector + 1 & 0xFF;
                    this.readSectors(command);
                } else {
                    this.finish();
                }
            });
        });
    }

    /** What the status says about the mark before the data. Directories have a different one. */
    private recordType(mark: number): number {
        if (this.chip === 1771) return (0xFB - mark) << 5;
        return mark & 0x02 ? 0 : 0x20;
    }

    /** Hands the program bytes as they pass, then goes on after the CRC. */
    private deliver(count: number, byte: (i: number) => number, start: number, byteTime: number, then: () => void): void {
        const step = (i: number): void => {
            this.at(start + (i + 2) * byteTime, () => {
                if (this.request) this.errors |= LOST;
                this.data = byte(i);
                this.request = true;
                if (i + 1 < count) step(i + 1);
                else this.at(start + (count + 3) * byteTime, then);
            });
        };
        step(0);
    }

    private writeSectors(command: number): void {
        if (this.disk?.writeProtected) {
            this.finish(WRITE_PROTECTED);
            return;
        }
        this.find(header => this.isWanted(header, command), (track, header, time) => {
            const { double } = header, step = track.step(double), size = this.sizeOf(header, command);
            const placeTime = this.turn / track.length, headerEnd = header.at + HEADER_LENGTH * step;
            const mark = track.findMark(header) ?? headerEnd + (double ? MARK_AFTER.double : MARK_AFTER.single) * step;
            const markTime = time + (mark - header.at) * placeTime;
            const write = (i: number): void => {
                if (this.request) this.errors |= LOST;
                track.write(mark + (i + 1) * step, this.request ? 0 : this.data, double);
                this.request = i + 1 < size;
                this.at(markTime + (i + 2) * step * placeTime, () => {
                    if (i + 1 < size) {
                        write(i + 1);
                        return;
                    }
                    track.writeCrc(mark, size + 1, double);
                    this.wrote();
                    if (command & 0x10) {
                        this.sector = this.sector + 1 & 0xFF;
                        this.writeSectors(command);
                    } else {
                        this.finish();
                    }
                });
            };
            this.at(time + (HEADER_LENGTH + 2) * step * placeTime, () => {
                this.request = true;
                this.at(markTime, () => {
                    // Without a first byte in time, the controller leaves the sector alone.
                    if (this.request) {
                        this.finish(LOST);
                        return;
                    }
                    for (let place = headerEnd + (double ? 22 : 11) * step; place < mark - (double ? 3 : 0); place += step) {
                        track.write(place, 0, double);
                    }
                    if (double) for (let i = 1; i <= 3; i++) track.write(mark - i, 0xA1, true);
                    track.write(mark, this.chip === 1771 ? 0xFB - (command & 3) : command & 1 ? 0xF8 : 0xFB, double);
                    this.at(markTime + step * placeTime, () => write(0));
                });
            });
        });
    }

    private wrote(): void {
        const disk = this.disks[this.drive];
        if (disk) disk.version++;
    }

    // ---- Headers and whole tracks ----

    private readHeader(): void {
        this.find(() => true, (track, header, time) => {
            const step = track.step(header.double);
            this.deliver(HEADER_LENGTH - 1, i => track.read(header.at + (i + 1) * step), time, step * this.turn / track.length, () => {
                this.sector = header.track;
                this.finish();
            });
        });
    }

    private readWholeTrack(): void {
        const track = this.underHead;
        if (!track) return;
        const step = track.step(this.double), start = this.nextIndex();
        this.at(start, () => this.deliver(Math.floor(track.length / step), i => track.read(i * step), start,
            step * this.turn / track.length, () => this.finish()));
    }

    private writeWholeTrack(): void {
        const disk = this.disk;
        if (!disk) return;
        if (disk.writeProtected) {
            this.finish(WRITE_PROTECTED);
            return;
        }
        this.request = true;
        const start = this.nextIndex();
        this.at(start, () => {
            const track = disk.trackToFormat(this.heads[this.drive], this.side);
            if (!track || this.request) {
                this.finish(track ? LOST : WRITE_FAULT);
                return;
            }
            const writer = new TrackWriter(track, this.double);
            const write = (): void => {
                if (writer.full) {
                    this.request = false;
                    disk.version++;
                    this.finish();
                    return;
                }
                if (this.request) this.errors |= LOST;
                writer.put(this.request ? 0 : this.data);
                this.request = true;
                this.at(start + writer.at * this.turn / track.length, write);
            };
            write();
        });
    }
}
