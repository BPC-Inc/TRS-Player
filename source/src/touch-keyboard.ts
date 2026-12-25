/*
 * The on-screen keyboard, laid out like the one in TRS-80 Player: a Model I's rows, with the arrows
 * on both sides of the space bar, where two thumbs reach them.
 * By Steve Brown of 80retro.com with a solid assist from Claude.
 * Copyright (C) 2026 Steve Brown. MIT License.
 */
import { BREAK, CAPS, CLEAR, CONTROL, DOWN, ENTER, F1, F2, F3, Key, LEFT, RIGHT, SHIFT, shiftedCharacter, SPACE, strokeFor, UP } from "./keyboard";
import { Taps } from "./taps";

interface KeyCap {
    key: Key;
    label: string;
    /** Width, where a letter is 1. The keys share out the whole row. */
    width: number;
    /** What a screen reader says, if not the label. */
    name?: string;
}

const plain = (characters: string): KeyCap[] =>
    [...characters].map(label => ({ key: strokeFor(label)!.key, label, width: 1 }));
const shiftCap: KeyCap = { key: SHIFT, label: "SHIFT", width: 1.6 };

const ROWS: KeyCap[][] = [
    [...plain("1234567890:-"), { key: BREAK, label: "BREAK", width: 1.8 }],
    [...plain("@QWERTYUIOP"), { key: CLEAR, label: "CLEAR", width: 1.6 }],
    [...plain("ASDFGHJKL;"), { key: ENTER, label: "ENTER", width: 2 }],
    [shiftCap, ...plain("ZXCVBNM,./"), shiftCap],
    [
        { key: LEFT, label: "←", width: 1.8, name: "Left arrow" },
        { key: UP, label: "↑", width: 1.8, name: "Up arrow" },
        { key: SPACE, label: "SPACE", width: 5 },
        { key: DOWN, label: "↓", width: 1.8, name: "Down arrow" },
        { key: RIGHT, label: "→", width: 1.8, name: "Right arrow" },
    ],
];

/** The keys that only a Model 4 has, in a low row above the others. */
const MODEL_4_ROW: KeyCap[] = [
    { key: CONTROL, label: "CTRL", width: 1.5, name: "Control" },
    { key: CAPS, label: "CAPS", width: 1.5 },
    { key: F1, label: "F1", width: 1 },
    { key: F2, label: "F2", width: 1 },
    { key: F3, label: "F3", width: 1 },
];

/** What a tap on SHIFT or CTRL does to the keys after it. */
type ModifierState = "off" | "next key" | "locked";
const NEXT_STATE: Record<ModifierState, ModifierState> = { "off": "next key", "next key": "locked", "locked": "off" };

export class TouchKeyboard {
    private readonly modifiers = new Map<Key, { state: ModifierState; caps: HTMLButtonElement[] }>([
        [SHIFT, { state: "off", caps: [] }],
        [CONTROL, { state: "off", caps: [] }],
    ]);
    /** What lets go of the key under each finger. */
    private readonly fingers = new Map<number, () => void>();

    /**
     * @param taps gives the taps of the machine that is running now
     * @param hasModel4Keys whether to show the row of keys that only a Model 4 has
     */
    constructor(private readonly container: HTMLElement, private readonly taps: () => Taps, hasModel4Keys = false) {
        for (const caps of hasModel4Keys ? [MODEL_4_ROW, ...ROWS] : ROWS) {
            const row = document.createElement("div");
            row.classList.toggle("low", caps === MODEL_4_ROW);
            row.append(...caps.map(cap => this.makeCap(cap)));
            container.append(row);
        }
        // Holding a key isn't a long press. Without this, Android vibrates after half a second.
        // Pointer events, which work the keys, still arrive.
        container.addEventListener("touchstart", event => event.preventDefault(), { passive: false });
        container.addEventListener("contextmenu", event => event.preventDefault());
        window.addEventListener("blur", () => this.releaseAll());
    }

    private makeCap(cap: KeyCap): HTMLButtonElement {
        const button = document.createElement("button");
        button.type = "button";
        button.style.flexGrow = String(cap.width);
        const shifted = shiftedCharacter(cap.key);
        if (shifted) {
            const small = document.createElement("small");
            small.textContent = shifted;
            button.append(small);
        }
        // The 0 has nothing above it, but should line up with the other digits.
        button.classList.toggle("two", shifted !== undefined || cap.label === "0");
        button.classList.toggle("word", cap.label.length > 1);
        button.append(cap.label);
        button.setAttribute("aria-label", cap.name ?? cap.label);
        const modifier = this.modifiers.get(cap.key);
        if (modifier) {
            modifier.caps.push(button);
            button.setAttribute("aria-pressed", "false");
        }

        const lift = (event: PointerEvent): void => {
            this.fingers.get(event.pointerId)?.();
            this.fingers.delete(event.pointerId);
            button.classList.remove("down");
        };
        // Keeps the screen focused, so that a real keyboard goes on working too.
        button.addEventListener("mousedown", event => event.preventDefault());
        button.addEventListener("pointerdown", event => {
            if (event.button !== 0) return;
            button.setPointerCapture(event.pointerId);
            button.classList.add("down");
            this.fingers.set(event.pointerId, this.press(cap.key));
        });
        button.addEventListener("pointerup", lift);
        button.addEventListener("pointercancel", lift);
        button.addEventListener("click", event => {
            // Only for screen readers and the like. A finger or mouse has been dealt with above.
            if (event.detail === 0) this.press(cap.key)();
        });
        return button;
    }

    /** Presses a key and returns what lets go of it. */
    private press(key: Key): () => void {
        const taps = this.taps(), modifier = this.modifiers.get(key);
        const active = [...this.modifiers].filter(([, { state }]) => state !== "off").map(([active]) => active);
        const tap = taps.press(key, modifier ? [] : active);
        if (modifier) {
            this.setModifier(key, NEXT_STATE[modifier.state]);
        } else {
            for (const used of active) {
                if (this.modifiers.get(used)?.state === "next key") this.setModifier(used, "off");
            }
        }
        return () => taps.release(tap);
    }

    private setModifier(key: Key, state: ModifierState): void {
        const modifier = this.modifiers.get(key)!;
        modifier.state = state;
        for (const cap of modifier.caps) {
            cap.setAttribute("aria-pressed", String(state !== "off"));
            cap.classList.toggle("locked", state === "locked");
        }
    }

    private releaseAll(): void {
        for (const release of this.fingers.values()) release();
        this.fingers.clear();
        this.container.querySelectorAll(".down").forEach(cap => cap.classList.remove("down"));
    }
}
