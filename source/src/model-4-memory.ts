/*
 * The Model 4's memory: 128K, a 2K screen and the ROM, and which of them a program sees where.
 * By Steve Brown of 80retro.com with a solid assist from Claude.
 * Copyright (C) 2026 Steve Brown. MIT License.
 *
 * Written from Radio Shack's Model 4 Technical Reference Manual and the port list at trs-80.com.
 */

const RAM_SIZE = 0x20000, BANK_SIZE = 0x8000, SCREEN_SIZE = 0x800, ROM_SIZE = 0x3800;
/** Memory is handed out in pieces of 1K. */
const PIECE_BITS = 10, PIECE_SIZE = 1 << PIECE_BITS, PIECES = 64;
/** Everything sits in one array: the memory, then the screen, then the ROM. */
const SCREEN_AT = RAM_SIZE, ROM_AT = SCREEN_AT + SCREEN_SIZE;
/** Marks the piece where the keyboard is. */
const KEYBOARD_PIECE = -1;
const SPACE = 0x20;

/**
 * The bank in the lower and the upper half, for each value of bits 4 to 6 of port 84. The manuals
 * leave out 1, 4 and 5. Without bit 5 nothing moves, as far as they say.
 */
const BANKS = [[0, 1], [0, 1], [0, 2], [0, 3], [0, 1], [0, 1], [2, 1], [3, 1]];

export class Model4Memory {
    /** The first 128K are the memory, where banks 0 and 1 come first. */
    readonly bytes = new Uint8Array(ROM_AT + ROM_SIZE);
    /** What the last write to port 84 chose. */
    private options = 0;
    /** Where each piece of what the processor sees starts in the array. */
    private readonly pieces = new Int32Array(PIECES);

    constructor(rom: Uint8Array) {
        this.bytes.fill(SPACE, SCREEN_AT, ROM_AT);
        this.bytes.set(rom.subarray(0, ROM_SIZE), ROM_AT);
        this.choose(0);
    }

    /** Whether a program sees the ROM, as it does until a Model 4 system takes over. */
    get showsRom(): boolean {
        return (this.options & 0x03) === 0;
    }

    /** Whether the screen has 24 lines of 80 characters and not 16 of 64. */
    get isLarge(): boolean {
        return (this.options & 0x04) !== 0;
    }

    /** Whether bit 7 of a character on the screen swaps light and dark. */
    get canInvert(): boolean {
        return (this.options & 0x08) !== 0;
    }

    /** Takes a value written to port 84. */
    choose(options: number): void {
        this.options = options;
        const banks = BANKS[options >> 4 & 0x07];
        for (let piece = 0; piece < PIECES; piece++) {
            const address = piece * PIECE_SIZE;
            this.pieces[piece] = address < BANK_SIZE ? banks[0] * BANK_SIZE + address
                : banks[1] * BANK_SIZE + address - BANK_SIZE;
        }
        const layout = options & 0x03;
        if (layout === 0) this.place(0, ROM_AT, ROM_SIZE);
        if (layout < 2) {
            this.pieces[0x3800 >> PIECE_BITS] = KEYBOARD_PIECE;
            // There is only room for half of the screen here. Bit 7 says which.
            this.place(0x3C00, SCREEN_AT + (options & 0x80 ? PIECE_SIZE : 0), PIECE_SIZE);
        } else if (layout === 2) {
            this.pieces[0xF400 >> PIECE_BITS] = KEYBOARD_PIECE;
            this.place(0xF800, SCREEN_AT, SCREEN_SIZE);
        }
    }

    private place(address: number, start: number, size: number): void {
        for (let offset = 0; offset < size; offset += PIECE_SIZE) {
            this.pieces[(address + offset) >> PIECE_BITS] = start + offset;
        }
    }

    /** Reads a byte, or nothing where the keyboard is. */
    read(address: number): number | undefined {
        const start = this.pieces[address >> PIECE_BITS];
        return start === KEYBOARD_PIECE ? undefined : this.bytes[start + (address & PIECE_SIZE - 1)];
    }

    /** Writes a byte, and returns whether that changed the screen. */
    write(address: number, value: number): boolean {
        const start = this.pieces[address >> PIECE_BITS];
        if (start === KEYBOARD_PIECE || start >= ROM_AT) return false;
        const at = start + (address & PIECE_SIZE - 1);
        const isChange = start >= SCREEN_AT && this.bytes[at] !== value;
        this.bytes[at] = value;
        return isChange;
    }

    /** Characters on the screen, from one of its 2048 places on. After the last comes the first. */
    screen(start: number, length: number): Uint8Array {
        const all = this.bytes.subarray(SCREEN_AT, ROM_AT);
        if (start + length <= SCREEN_SIZE) return all.subarray(start, start + length);
        return Uint8Array.from({ length }, (_, i) => all[(start + i) % SCREEN_SIZE]);
    }
}
