/*
 * Keys tapped on the screen. A tap can be shorter than a program needs to notice it, and a
 * BASIC program may be busy for seconds, so taps wait in line until the one before is taken.
 * By Steve Brown of 80retro.com with a solid assist from Claude.
 * Copyright (C) 2026 Steve Brown. MIT License.
 */
import { Key, Keyboard } from "./keyboard";

/** How long to wait for a program to take a key, in seconds, before deciding that it won't. */
const LONGEST_WAIT = 5;

interface Tap {
    key: Key;
    /** Keys such as SHIFT that go down with it. */
    modifiers: Key[];
    /** Whether the finger is off the key by now. */
    released: boolean;
}

export class Taps {
    private readonly waiting: Tap[] = [];
    private readonly down = new Set<Tap>();
    private latest?: Tap;
    private pressedAt = -Infinity;
    /**
     * Whether the program seems to take keys the way BASIC's INKEY$ does. One that only looks
     * at the keyboard's memory never does, and its keys mustn't be held up.
     */
    private takesKeys = true;

    /**
     * @param hasTakenKey whether the program has dealt with the last key it was given
     * @param clockRate T-states per second
     * @param hold how long a key stays down at least, in T-states
     */
    constructor(private readonly keyboard: Keyboard, private readonly hasTakenKey: () => boolean,
        private readonly clockRate: number, private readonly hold: number) {}

    /** A finger goes down on a key. Pass the result to release when it comes up. */
    press(key: Key, modifiers: Key[] = []): Tap {
        const tap = { key, modifiers, released: false };
        this.waiting.push(tap);
        return tap;
    }

    release(tap: Tap): void {
        tap.released = true;
        if (!this.down.delete(tap)) return;
        this.keyboard.release(tap.key);
        for (const modifier of tap.modifiers) {
            if (![...this.down].some(other => other.modifiers.includes(modifier))) this.keyboard.release(modifier);
        }
    }

    /** Presses the next key in line if its turn has come. Call this between runs of the machine. */
    update(clock: number): void {
        const tap = this.waiting[0];
        if (!tap || !this.isReady(clock)) return;
        this.waiting.shift();
        for (const modifier of tap.modifiers) this.keyboard.press(modifier);
        this.keyboard.press(tap.key);
        this.down.add(tap);
        this.latest = tap;
        this.pressedAt = clock;
        if (tap.released) this.release(tap);
    }

    private isReady(clock: number): boolean {
        // Leave time to see the last key go down and, unless a finger is still on it, come up.
        const waited = clock - this.pressedAt;
        if (waited < this.hold * (this.latest?.released ? 2 : 1)) return false;
        if (this.hasTakenKey()) {
            this.takesKeys = true;
        } else if (this.takesKeys && waited < LONGEST_WAIT * this.clockRate) {
            return false;
        } else {
            this.takesKeys = false;
        }
        return true;
    }
}
