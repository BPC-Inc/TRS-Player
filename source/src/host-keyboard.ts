/*
 * Passes this computer's keyboard on to the TRS-80's.
 * By Steve Brown of 80retro.com with a solid assist from Claude.
 * Copyright (C) 2026 Steve Brown. MIT License.
 */
import { BREAK, CAPS, CLEAR, CONTROL, DOWN, ENTER, F1, F2, F3, Key, Keyboard, LEFT, RIGHT, SHIFT, SPACE, strokeFor, UP } from "./keyboard";

const NAMED_KEYS: Record<string, Key> = {
    Enter: ENTER, Escape: BREAK, Home: CLEAR, Backspace: LEFT,
    ArrowUp: UP, ArrowDown: DOWN, ArrowLeft: LEFT, ArrowRight: RIGHT, " ": SPACE,
};
const MODEL_4_KEYS: Record<string, Key> = { Control: CONTROL, F1, F2, F3 };

export class HostKeyboard {
    /** Keys down now, by their place on this computer's keyboard, and whether each sets SHIFT. */
    private readonly held = new Map<string, { key: Key; shift?: boolean }>();
    private hostShift = false;

    /**
     * @param screen the element that has the focus while a person types
     * @param keyboard gives the TRS-80's keyboard, which changes when the computer restarts
     * @param hasModel4Keys whether it has the keys that only a Model 4 has. Ctrl is one of them,
     *     so the browser's own shortcuts with it only work while the screen doesn't have the focus.
     */
    constructor(screen: HTMLElement, private readonly keyboard: () => Keyboard | undefined, private readonly hasModel4Keys = false) {
        screen.addEventListener("keydown", event => this.press(event));
        screen.addEventListener("keyup", event => this.release(event));
        screen.addEventListener("blur", () => {
            this.clear();
            this.hostShift = false;
            this.keyboard()?.releaseAll();
        });
    }

    /** Forgets the keys that are down, for a new computer. */
    clear(): void {
        this.held.clear();
    }

    private press(event: KeyboardEvent): void {
        this.hostShift = event.shiftKey;
        if (event.ctrlKey && !this.hasModel4Keys || event.altKey || event.metaKey || event.key === "Tab") return;
        if (event.key === "CapsLock" && this.hasModel4Keys) {
            // This computer's key may stay down until the next press, but the program expects a tap.
            this.keyboard()?.press(CAPS);
            this.keyboard()?.release(CAPS);
            return;
        }
        const named = NAMED_KEYS[event.key] ?? (this.hasModel4Keys ? MODEL_4_KEYS[event.key] : undefined);
        const stroke = strokeFor(event.key);
        if (named !== undefined) {
            this.held.set(event.code, { key: named });
        } else if (stroke && event.key.length === 1) {
            const isLetter = /^[a-z]$/i.test(event.key);
            this.held.set(event.code, { key: stroke.key, shift: isLetter ? undefined : stroke.shift });
        } else if (event.key !== "Shift") {
            return;
        }
        event.preventDefault();
        this.updateShift();
        const pressed = this.held.get(event.code);
        if (pressed) this.keyboard()?.press(pressed.key);
    }

    private release(event: KeyboardEvent): void {
        this.hostShift = event.shiftKey;
        const released = this.held.get(event.code);
        this.held.delete(event.code);
        if (released && ![...this.held.values()].some(({ key }) => key === released.key)) this.keyboard()?.release(released.key);
        this.updateShift();
    }

    /** The newest key that needs SHIFT up or down decides; otherwise it follows this keyboard's. */
    private updateShift(): void {
        const deciding = [...this.held.values()].reverse().find(({ shift }) => shift !== undefined);
        if (deciding?.shift ?? this.hostShift) this.keyboard()?.press(SHIFT);
        else this.keyboard()?.release(SHIFT);
    }
}
