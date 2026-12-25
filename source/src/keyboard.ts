/*
 * The keyboard: 8 rows of 8 switches that a program reads as memory.
 * By Steve Brown of 80retro.com with a solid assist from Claude.
 * Copyright (C) 2026 Steve Brown. MIT License.
 */

/** A key is its row times 8 plus its bit in that row. */
export type Key = number;

/** The keys that print something, in matrix order. Row 3 has only three keys. */
const PRINTING = "@ABCDEFGHIJKLMNOPQRSTUVWXYZ     0123456789:;,-./";
/** What the keys from 1 to / print with SHIFT. */
const SHIFTED = "!\"#$%&'()*+<=>?";
const FIRST_SHIFTED: Key = PRINTING.indexOf("1");

export const ENTER: Key = 48, CLEAR: Key = 49, BREAK: Key = 50, UP: Key = 51,
    DOWN: Key = 52, LEFT: Key = 53, RIGHT: Key = 54, SPACE: Key = 55, SHIFT: Key = 56;
/** Keys that only a Model 4 has. */
export const CONTROL: Key = 58, CAPS: Key = 59, F1: Key = 60, F2: Key = 61, F3: Key = 62;

export interface Stroke {
    key: Key;
    /** Whether the character needs SHIFT. */
    shift: boolean;
}

/** The key that types a character. Letters of either case give the plain letter key. */
export function strokeFor(character: string): Stroke | undefined {
    if (character === "\n") return { key: ENTER, shift: false };
    if (character === " ") return { key: SPACE, shift: false };
    const plain = PRINTING.indexOf(character.toUpperCase());
    if (plain >= 0) return { key: plain, shift: false };
    const shifted = SHIFTED.indexOf(character);
    return shifted >= 0 ? { key: FIRST_SHIFTED + shifted, shift: true } : undefined;
}

/** What a key prints with SHIFT, if that is a different character. */
export function shiftedCharacter(key: Key): string | undefined {
    return SHIFTED[key - FIRST_SHIFTED];
}

export class Keyboard {
    private readonly rows = new Uint8Array(8);
    private readonly pressedAt = new Map<Key, number>();
    private readonly releasing = new Set<Key>();
    /**
     * Keys pressed again before their last tap was over: when to press them, which isn't
     * known until they come up, and whether the new tap is over by now.
     */
    private readonly repeats = new Map<Key, { at: number; released: boolean }>();
    private typing: Stroke[] = [];
    private nextStroke = 0;
    private now = 0;

    /**
     * @param hold how long a key stays down at least, in T-states, so that a tap shorter
     *     than a program's keyboard scan isn't missed. Typed text has the same gap between keys.
     */
    constructor(readonly hold: number) {}

    /** What the processor sees: the rows picked by the low 8 address lines, combined. */
    read(address: number): number {
        let value = 0;
        for (let row = 0; row < 8; row++) {
            if (address & 1 << row) value |= this.rows[row];
        }
        return value;
    }

    press(key: Key): void {
        // SHIFT and the like only change other keys, so nothing has to see them come up in between.
        if (key >= SHIFT) this.releasing.delete(key);
        if (this.releasing.has(key) || this.repeats.has(key)) {
            // The program must see the key come up first, or it would miss the second L of HELLO.
            this.repeats.set(key, { at: this.repeats.get(key)?.at ?? Infinity, released: false });
            return;
        }
        if (!this.pressedAt.has(key)) this.pressedAt.set(key, this.now);
        this.rows[key >> 3] |= 1 << (key & 7);
    }

    release(key: Key): void {
        const repeat = this.repeats.get(key);
        if (repeat) repeat.released = true;
        else if (this.pressedAt.has(key)) this.releasing.add(key);
    }

    releaseAll(): void {
        for (const key of [...this.pressedAt.keys(), ...this.repeats.keys()]) this.release(key);
    }

    /** Types text by pressing the keys one after another. Characters with no key are left out. */
    type(text: string): void {
        for (const character of text) {
            const stroke = strokeFor(character);
            if (stroke) this.typing.push(stroke);
        }
    }

    get busy(): boolean {
        return this.typing.length > 0 || this.pressedAt.size > 0 || this.repeats.size > 0;
    }

    /** Lets go of keys whose time is up, and presses those whose turn it is. */
    advance(clock: number): void {
        this.now = clock;
        for (const key of this.releasing) {
            if (clock - this.pressedAt.get(key)! >= this.hold) {
                this.rows[key >> 3] &= ~(1 << (key & 7));
                this.pressedAt.delete(key);
                this.releasing.delete(key);
                const repeat = this.repeats.get(key);
                if (repeat) repeat.at = clock + this.hold;
            }
        }
        for (const [key, { at, released }] of this.repeats) {
            if (clock >= at) {
                this.repeats.delete(key);
                this.press(key);
                if (released) this.release(key);
            }
        }
        if (this.typing.length && clock >= this.nextStroke) {
            const { key, shift } = this.typing.shift()!;
            if (shift) {
                this.press(SHIFT);
                this.release(SHIFT);
            }
            this.press(key);
            this.release(key);
            this.nextStroke = clock + 2 * this.hold;
        }
    }
}
