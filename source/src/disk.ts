/*
 * A diskette, kept as the bytes that pass under the drive's head, in the layout of a DMK file.
 * JV1 and JV3 files, which have only the contents of the sectors, are turned into that.
 * By Steve Brown of 80retro.com with a solid assist from Claude.
 * Copyright (C) 2026 Steve Brown. MIT License.
 *
 * A DMK file has a 16-byte header, then every track: 64 pointers to the sector headers on it,
 * then its bytes. Tracks in single density usually have each byte twice, so that a place in the
 * track stands for the same time in both densities.
 */
const HEADER = 16, POINTERS = 128;
const WRITE_PROTECT = 0, TRACKS = 1, TRACK_LENGTH = 2, OPTIONS = 4, REAL_DISK = 12;
/** Options of a DMK file. */
const ONE_SIDE = 0x10, SINGLE_BYTES = 0x40;
/** In a pointer: the sector is in double density. The low 14 bits are where it starts. */
const DOUBLE = 0x8000, PLACE = 0x3FFF;
/** The length of a track with its pointers, as made by most programs. */
const USUAL_LENGTH = 0x1900;
export const MOST_TRACKS = 96;
/** The length of a sector's header, and the farthest after it that the data's mark may be. */
const HEADER_LENGTH = 7, MARK_WITHIN = { single: 30, double: 43 };

const SECTOR = 256, JV1_SECTORS = 10, JV1_DIRECTORY = 17;
const JV3_SECTORS = 2901, JV3_HEADERS = JV3_SECTORS * 3 + 1, FREE = 0xFF;

/** The CRC that ends sector headers and sectors. */
export function addToCrc(crc: number, byte: number): number {
    crc ^= byte << 8;
    for (let bit = 0; bit < 8; bit++) crc = (crc & 0x8000 ? crc << 1 ^ 0x1021 : crc << 1) & 0xFFFF;
    return crc;
}

/** Where the CRC starts: in double density, the three A1 bytes before a mark count too. */
const startOfCrc = (double: boolean): number => double ? 0xCDB4 : 0xFFFF;

export interface SectorHeader {
    /** Where the header's mark is in the track. */
    at: number;
    double: boolean;
    track: number;
    side: number;
    sector: number;
    sizeCode: number;
    crcIsGood: boolean;
}

interface NewSector {
    track: number;
    side: number;
    sector: number;
    sizeCode: number;
    double: boolean;
    mark: number;
    badCrc?: boolean;
    data: Uint8Array;
}

/** One side of one track. */
export class Track {
    readonly length: number;

    constructor(private readonly pointers: Uint8Array, readonly bytes: Uint8Array, private readonly singleBytes: boolean) {
        this.length = bytes.length;
    }

    /** How many places a byte takes. */
    step(double: boolean): number {
        return double || this.singleBytes ? 1 : 2;
    }

    read(at: number): number {
        return this.bytes[at % this.length];
    }

    write(at: number, value: number, double: boolean): void {
        for (let i = this.step(double) - 1; i >= 0; i--) this.bytes[(at + i) % this.length] = value;
    }

    headers(): SectorHeader[] {
        const headers: SectorHeader[] = [];
        for (let i = 0; i < POINTERS; i += 2) {
            const pointer = this.pointers[i] | this.pointers[i + 1] << 8;
            if (!pointer) break;
            const at = (pointer & PLACE) - POINTERS, double = (pointer & DOUBLE) !== 0;
            if (at < 0 || at >= this.length) continue;
            const step = this.step(double);
            const [track, side, sector, sizeCode] = [1, 2, 3, 4].map(n => this.read(at + n * step));
            headers.push({ at, double, track, side, sector, sizeCode, crcIsGood: this.crcIsGood(at, 5, double) });
        }
        return headers;
    }

    /** Where the mark before a sector's data is, if it's there. */
    findMark(header: SectorHeader): number | undefined {
        const step = this.step(header.double), end = header.at + HEADER_LENGTH * step;
        const within = header.double ? MARK_WITHIN.double : MARK_WITHIN.single;
        for (let i = 0; i <= within; i++) {
            const at = end + i * step, byte = this.read(at);
            if (byte >= 0xF8 && byte <= 0xFB && (!header.double || this.read(at - 1) === 0xA1)) return at;
        }
        return undefined;
    }

    /** Whether the CRC after some bytes, of which the first is a mark, is theirs. */
    crcIsGood(at: number, count: number, double: boolean): boolean {
        const step = this.step(double);
        let crc = startOfCrc(double);
        // Going over the CRC itself too gives 0 if it's right.
        for (let i = 0; i < count + 2; i++) crc = addToCrc(crc, this.read(at + i * step));
        return crc === 0;
    }

    writeCrc(at: number, count: number, double: boolean): void {
        const step = this.step(double);
        let crc = startOfCrc(double);
        for (let i = 0; i < count; i++) crc = addToCrc(crc, this.read(at + i * step));
        this.write(at + count * step, crc >> 8, double);
        this.write(at + (count + 1) * step, crc & 0xFF, double);
    }

    clearPointers(): void {
        this.pointers.fill(0);
    }

    addPointer(at: number, double: boolean): void {
        for (let i = 0; i < POINTERS; i += 2) {
            if (this.pointers[i] || this.pointers[i + 1]) continue;
            const pointer = at + POINTERS | (double ? DOUBLE : 0);
            this.pointers[i] = pointer;
            this.pointers[i + 1] = pointer >> 8;
            return;
        }
    }
}

/**
 * Lays down a whole track from what a formatting program gives the controller, in which some
 * bytes stand for marks and CRCs.
 */
export class TrackWriter {
    at = 0;
    private crc = 0xFFFF;
    /** Whether the last byte was the A1 that comes before marks in double density. */
    private afterSync = false;

    constructor(private readonly track: Track, private readonly double: boolean) {
        track.clearPointers();
    }

    get full(): boolean {
        return this.at >= this.track.length;
    }

    put(byte: number): void {
        const wasAfterSync = this.afterSync;
        this.afterSync = false;
        if (byte === 0xF7) {
            const crc = this.crc;
            this.lay(crc >> 8);
            this.lay(crc & 0xFF);
        } else if (!this.double) {
            if (byte >= 0xF8 && byte <= 0xFB || byte === 0xFE) this.crc = startOfCrc(false);
            if (byte === 0xFE && !this.full) this.track.addPointer(this.at, false);
            this.lay(byte);
        } else if (byte === 0xF5) {
            if (!wasAfterSync) this.crc = 0xFFFF;
            this.lay(0xA1);
            this.afterSync = true;
        } else {
            if (byte === 0xFE && wasAfterSync && !this.full) this.track.addPointer(this.at, true);
            this.lay(byte === 0xF6 ? 0xC2 : byte);
        }
    }

    private lay(byte: number): void {
        if (this.full) return;
        this.track.write(this.at, byte, this.double);
        this.crc = addToCrc(this.crc, byte);
        this.at += this.track.step(this.double);
    }
}

export class Disk {
    /** Goes up whenever something is written on the disk. */
    version = 0;

    /** @param file a whole DMK file, which the disk goes on to change */
    constructor(private file: Uint8Array) {}

    /** The disk as a DMK file. */
    get contents(): Uint8Array {
        return this.file;
    }

    get tracks(): number {
        return this.file[TRACKS];
    }

    get sides(): number {
        return this.file[OPTIONS] & ONE_SIDE ? 1 : 2;
    }

    get writeProtected(): boolean {
        return this.file[WRITE_PROTECT] === 0xFF;
    }

    private get trackLength(): number {
        return lengthOfTrack(this.file);
    }

    /** One side of a track, or nothing if the file ends before it. */
    track(track: number, side: number): Track | undefined {
        if (track >= this.tracks || side >= this.sides) return undefined;
        const start = HEADER + (track * this.sides + side) * this.trackLength;
        const bytes = this.file.subarray(start, start + this.trackLength);
        return new Track(bytes.subarray(0, POINTERS), bytes.subarray(POINTERS), (this.file[OPTIONS] & SINGLE_BYTES) !== 0);
    }

    /** Makes room for a track that is about to be formatted. */
    trackToFormat(track: number, side: number): Track | undefined {
        if (track >= this.tracks && track < MOST_TRACKS) {
            const longer = new Uint8Array(HEADER + (track + 1) * this.sides * this.trackLength);
            longer.set(this.file);
            longer[TRACKS] = track + 1;
            this.file = longer;
        }
        return this.track(track, side);
    }

    /**
     * What is in every sector that can be read, after the mark that comes before it. The names
     * say where a sector is: track, side, number and density.
     */
    sectors(): Map<string, Uint8Array> {
        const sectors = new Map<string, Uint8Array>();
        this.eachSector((name, track, mark, size, double) => {
            const step = track.step(double);
            if (track.crcIsGood(mark, size + 1, double)) {
                sectors.set(name, Uint8Array.from({ length: size + 1 }, (_, i) => track.read(mark + i * step)));
            }
        });
        return sectors;
    }

    /** Writes sectors as sectors() gives them. Leaves out any that the disk has no place for. */
    setSectors(sectors: ReadonlyMap<string, Uint8Array>): void {
        this.eachSector((name, track, mark, size, double) => {
            const bytes = sectors.get(name), step = track.step(double);
            if (bytes?.length !== size + 1 || bytes[0] < 0xF8 || bytes[0] > 0xFB) return;
            bytes.forEach((byte, i) => track.write(mark + i * step, byte, double));
            track.writeCrc(mark, size + 1, double);
        });
    }

    private eachSector(visit: (name: string, track: Track, mark: number, size: number, double: boolean) => void): void {
        for (let number = 0; number < this.tracks; number++) {
            for (let side = 0; side < this.sides; side++) {
                const track = this.track(number, side)!;
                for (const header of track.headers()) {
                    const mark = header.crcIsGood ? track.findMark(header) : undefined;
                    if (mark === undefined) continue;
                    const name = [number, side, header.sector, header.double ? "d" : "s"].join(".");
                    visit(name, track, mark, 128 << (header.sizeCode & 3), header.double);
                }
            }
        }
    }

    /** Whether the first track, which a computer starts from, is in double density. */
    get startsInDoubleDensity(): boolean {
        const headers = this.track(0, 0)?.headers() ?? [];
        return headers.length > 0 && headers.every(({ double }) => double);
    }
}

const lengthOfTrack = (file: Uint8Array): number => file[TRACK_LENGTH] | file[TRACK_LENGTH + 1] << 8;

function isDmk(file: Uint8Array): boolean {
    const length = lengthOfTrack(file), sides = file[OPTIONS] & ONE_SIDE ? 1 : 2;
    return (file[WRITE_PROTECT] === 0 || file[WRITE_PROTECT] === 0xFF)
        && file[TRACKS] > 0 && file[TRACKS] <= MOST_TRACKS && length > POINTERS && length <= PLACE
        && file.subarray(REAL_DISK, HEADER).every(byte => byte === 0)
        && file.length === HEADER + file[TRACKS] * sides * length;
}

/** Makes a disk with the given sectors, in the order they have on each track. */
function diskOf(sectors: NewSector[], writeProtected: boolean): Disk {
    const byTrack = new Map<number, NewSector[]>();
    for (const sector of sectors) {
        const key = sector.track * 2 + sector.side;
        byTrack.set(key, [...byTrack.get(key) ?? [], sector]);
    }
    const formatted = new Map([...byTrack].map(([key, onTrack]) => [key, formatFor(onTrack)]));
    const tracks = Math.max(...sectors.map(({ track }) => track)) + 1;
    const sides = Math.max(...sectors.map(({ side }) => side)) + 1;
    const needed = Math.max(...[...formatted.values()].map(parts => parts.reduce((sum, { double, bytes }) => {
        // An F7 becomes two bytes.
        return sum + (bytes.length + bytes.filter(byte => byte === 0xF7).length) * (double ? 1 : 2);
    }, 0)));
    const length = Math.max(USUAL_LENGTH, needed + POINTERS);
    if (length > PLACE) throw new Error("This disk file has more on a track than fits.");
    const file = new Uint8Array(HEADER + tracks * sides * length);
    file.set([writeProtected ? 0xFF : 0, tracks, length & 0xFF, length >> 8, sides === 1 ? ONE_SIDE : 0]);
    const disk = new Disk(file);
    for (const [key, onTrack] of byTrack) {
        const track = disk.track(key >> 1, key & 1)!;
        track.bytes.fill(onTrack.some(({ double }) => double) ? 0x4E : 0xFF);
        track.clearPointers();
        layOut(track, onTrack);
    }
    return disk;
}

/** The bytes around a sector: gaps, marks and CRCs. The sector's own data isn't in it. */
function formatFor(sectors: NewSector[]): { double: boolean; bytes: number[] }[] {
    return sectors.map(({ track, side, sector, sizeCode, double, mark, data }) => {
        const repeat = (count: number, byte: number): number[] => new Array(count).fill(byte);
        const header = [0xFE, track, side, sector, sizeCode, 0xF7];
        const space = repeat(data.length, 0);
        const bytes = double
            ? [...repeat(12, 0), 0xF5, 0xF5, 0xF5, ...header, ...repeat(22, 0x4E), ...repeat(12, 0), 0xF5, 0xF5, 0xF5, mark, ...space, 0xF7, ...repeat(18, 0x4E)]
            : [...repeat(6, 0), ...header, ...repeat(11, 0xFF), ...repeat(6, 0), mark, ...space, 0xF7, ...repeat(9, 0xFF)];
        return { double, bytes };
    });
}

function layOut(track: Track, sectors: NewSector[]): void {
    let at = 0;
    formatFor(sectors).forEach(({ double, bytes }, i) => {
        const { data, badCrc } = sectors[i], step = track.step(double);
        // The track has both densities if its sectors do, so each part gets its own writer.
        const part = new Track(new Uint8Array(POINTERS), track.bytes.subarray(at), false);
        const writer = new TrackWriter(part, double);
        for (const byte of bytes) writer.put(byte);
        const headerAt = part.headers()[0].at;
        track.addPointer(at + headerAt, double);
        const markAt = headerAt + (double ? 7 + 22 + 12 + 3 : 7 + 11 + 6) * step;
        data.forEach((byte, n) => part.write(markAt + (n + 1) * step, byte, double));
        part.writeCrc(markAt, data.length + 1, double);
        if (badCrc) part.write(markAt + (data.length + 1) * step, ~part.read(markAt + (data.length + 1) * step), double);
        at += writer.at;
    });
}

/** JV1: the sectors of a Model I disk, ten to a track, and nothing else. */
function readJv1(file: Uint8Array): Disk {
    const sectors: NewSector[] = [];
    for (let track = 0; track * JV1_SECTORS * SECTOR < file.length; track++) {
        for (let i = 0; i < JV1_SECTORS; i++) {
            // Every other sector, as TRSDOS lays them out, so that it has time between them.
            const sector = (i >> 1) + (i & 1) * JV1_SECTORS / 2;
            const start = (track * JV1_SECTORS + sector) * SECTOR, data = new Uint8Array(SECTOR);
            data.set(file.subarray(start, start + SECTOR));
            sectors.push({ track, side: 0, sector, sizeCode: 1, double: false, data, mark: track === JV1_DIRECTORY ? 0xFA : 0xFB });
        }
    }
    return diskOf(sectors, false);
}

/** JV3: up to two blocks of sectors, each after a list of what they are. */
function readJv3(file: Uint8Array): Disk | undefined {
    const sectors: NewSector[] = [];
    for (let start = 0; start + JV3_HEADERS <= file.length;) {
        let at = start + JV3_HEADERS;
        for (let i = 0; i < JV3_SECTORS; i++) {
            const [track, sector, flags] = file.subarray(start + i * 3, start + i * 3 + 3);
            const free = track === FREE && sector === FREE;
            const sizeCode = (flags & 3) ^ (free ? 2 : 1), size = 128 << sizeCode;
            if (!free) {
                if (track >= MOST_TRACKS || at + size > file.length) return undefined;
                const double = (flags & 0x80) !== 0, kind = flags >> 5 & 3;
                const mark = double ? (kind === 1 ? 0xF8 : 0xFB) : 0xFB - kind;
                sectors.push({
                    track, sector, sizeCode, double, mark, side: flags >> 4 & 1, badCrc: (flags & 8) !== 0,
                    data: file.slice(at, at + size),
                });
            }
            at += size;
        }
        start = at;
    }
    return sectors.length ? diskOf(sectors, file[JV3_HEADERS - 1] !== 0xFF) : undefined;
}

/** Reads a disk file of any of the three kinds. Throws if it isn't one. */
export function readDisk(file: Uint8Array): Disk {
    if (isDmk(file)) return new Disk(file.slice());
    const jv3 = readJv3(file);
    if (jv3) return jv3;
    if (file.length > 0 && file.length % SECTOR === 0 && file.length <= MOST_TRACKS * JV1_SECTORS * SECTOR) return readJv1(file);
    throw new Error("That isn't a disk file the emulator knows. It reads DMK, JV1 and JV3 files, often named .dmk or .dsk.");
}
