// On-screen TRS-80 keyboard for touch screens.
// Part of TRS-80 Player. Author: Steve Brown <steve@80retro.com> (https://stevebrown.net/)
// Copyright (C) 2026 Steve Brown. License: GPL-2.0-or-later (see LICENSE).
//
// Each key sends a press when a finger goes down and a release when it lifts, so keys can
// be held (programs that read INKEY$ or PEEK the keyboard only see a key while it's down).
// SHIFT latches for the next key; tap it twice to lock it.

import {Keyboard} from "trs80-emulator";

interface KeyDef {
    label: string;      // Text on the key.
    key: string;        // Key name sent when not shifted.
    shifted?: string;   // Key name sent when SHIFT is on (defaults to key, with SHIFT held).
    top?: string;       // Small shifted legend above the label.
    width?: number;     // Relative width (default 1).
    cls?: string;       // Extra CSS class.
}

const letter = (c: string): KeyDef => ({label: c, key: c.toLowerCase(), shifted: c});
const sym = (c: string, s: string): KeyDef => ({label: c, key: c, shifted: s, top: s});

const ROWS: KeyDef[][] = [
    [sym("1", "!"), sym("2", "\""), sym("3", "#"), sym("4", "$"), sym("5", "%"), sym("6", "&"),
        sym("7", "'"), sym("8", "("), sym("9", ")"), {label: "0", key: "0"}, sym(":", "*"), sym("-", "="),
        {label: "BREAK", key: "Escape", width: 1.6, cls: "fn"}],
    [{label: "@", key: "@", shifted: "`"}, ..."QWERTYUIOP".split("").map(letter),
        {label: "CLEAR", key: "\\", width: 1.6, cls: "fn"}],
    [..."ASDFGHJKL".split("").map(letter), sym(";", "+"),
        {label: "ENTER", key: "Enter", width: 2.1, cls: "fn"}],
    [{label: "SHIFT", key: "Shift", width: 1.6, cls: "fn shift"}, ..."ZXCVBNM".split("").map(letter),
        sym(",", "<"), sym(".", ">"), sym("/", "?"), {label: "SHIFT", key: "Shift", width: 1.6, cls: "fn shift"}],
    [{label: "←", key: "ArrowLeft", width: 1.4, cls: "fn arrow"}, {label: "↑", key: "ArrowUp", width: 1.4, cls: "fn arrow"},
        {label: "SPACE", key: " ", width: 6, cls: "space"},
        {label: "↓", key: "ArrowDown", width: 1.4, cls: "fn arrow"}, {label: "→", key: "ArrowRight", width: 1.4, cls: "fn arrow"}],
];

// Where each key is in the keyboard matrix: [row, bit]. Level II's keyboard scan keeps the
// last state of each row it has seen at 4036h + row.
const MATRIX = new Map<string, [number, number]>();
["@ABCDEFG", "HIJKLMNO", "PQRSTUVW", "XYZ", "01234567", "89:;,-./"].forEach((keys, row) => {
    [...keys].forEach((key, bit) => {
        MATRIX.set(key, [row, bit]);
        MATRIX.set(key.toLowerCase(), [row, bit]);
    });
});
[..."_!\"#$%&'"].forEach((key, bit) => MATRIX.set(key, [4, bit]));
[..."()*+<=>?"].forEach((key, bit) => MATRIX.set(key, [5, bit]));
MATRIX.set("`", [0, 0]);
["Enter", "\\", "Escape", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", " "].forEach((key, bit) => MATRIX.set(key, [6, bit]));
const SCAN_TABLE = 0x4036;
// Level II keeps a key pressed while a program runs here until INKEY$ takes it.
const INKEY_KEY = 0x4099;

// The shortest time a key stays down, so a quick tap still registers with programs
// that poll the keyboard.
const MIN_HOLD_MS = 100;
// The longest a key waits for the program to take the one before it (so typing ahead while
// a program is busy works).
const MAX_QUEUE_MS = 10000;
// The longest a key waits for Basic to notice the one before it, and stays down after the
// finger lifts, waiting for Basic to notice it.
const UNSEEN_MS = 500;
// The least time between two key presses.
const MIN_GAP_MS = 40;
// How long after Basic's scan has seen a key it may take to reach 4099h while a program runs
// (it has taken up to about 120 ms). If it hasn't by then, the program took it some other way.
const BUFFER_MS = 200;
// The line Basic is running, FFFFh at the READY prompt (where keys don't go to 4099h).
const CURRENT_LINE = 0x40A2;

/** What the keyboard needs to know about Level II Basic (Model I and III). */
export interface BasicState {
    // Whether the machine runs Level II Basic (else the keyboard doesn't pace itself).
    isLevel2(): boolean;
    readMemory(address: number): number;
}

type ShiftMode = "off" | "once" | "locked";

// A tap: queued until it's sent, then held until the finger lifts.
interface Tap {
    keys: string[];
    node: HTMLElement;
    queued: number;     // When the finger went down.
    sent: number;       // When the press was sent to the emulator (0 until then).
    lifted: boolean;    // Whether the finger has lifted.
    seen: number;       // When Basic's keyboard scan saw it down (0 until then).
    buffered: boolean;  // Whether Basic has put it at 4099h for INKEY$.
    before: number;     // What was at 4099h when it was sent (perhaps a key nobody took).
    running: boolean;   // Whether a program was running (not at the READY prompt) since it was sent.
    matrix?: [number, number];
}

export class TouchKeyboard {
    public readonly node: HTMLElement;
    private shift: ShiftMode = "off";
    private lastShiftTap = 0;
    private readonly taps: Tap[] = [];
    private readonly byPointer = new Map<number, Tap>();
    private lastSent?: Tap;
    private timer = 0;

    /**
     * @param keyboard the emulator's keyboard.
     * @param basic with Level II Basic, each key waits until Basic has seen the one before it
     * and the program has taken it (up to 10 seconds), and stays down until Basic has seen it,
     * so quick taps aren't lost while a program is busy. Otherwise keys go straight through.
     */
    constructor(private readonly keyboard: Keyboard, private readonly basic?: BasicState) {
        this.node = document.createElement("div");
        this.node.className = "kbd";
        this.node.setAttribute("aria-label", "TRS-80 keyboard");
        for (const row of ROWS) {
            const rowNode = document.createElement("div");
            rowNode.className = "kbd-row";
            for (const def of row) {
                rowNode.append(this.makeKey(def));
            }
            this.node.append(rowNode);
        }
        // Long presses shouldn't open menus or select text.
        this.node.addEventListener("contextmenu", e => e.preventDefault());
    }

    private makeKey(def: KeyDef): HTMLElement {
        const k = document.createElement("div");
        k.className = "kbd-key" + (def.cls ? " " + def.cls : "");
        k.style.flexGrow = String(def.width ?? 1);
        k.setAttribute("role", "button");
        if (def.top !== undefined) {
            const top = document.createElement("span");
            top.className = "kbd-top";
            top.textContent = def.top;
            k.append(top);
        }
        const label = document.createElement("span");
        label.className = "kbd-label";
        label.textContent = def.label;
        k.append(label);

        k.addEventListener("pointerdown", e => {
            e.preventDefault();
            if (def.key === "Shift") {
                this.tapShift();
                return;
            }
            k.setPointerCapture(e.pointerId);
            this.press(e.pointerId, def, k);
        });
        const up = (e: PointerEvent) => this.lift(e.pointerId);
        k.addEventListener("pointerup", up);
        k.addEventListener("pointercancel", up);
        k.addEventListener("lostpointercapture", up);
        return k;
    }

    private tapShift(): void {
        const now = Date.now();
        if (this.shift === "off") {
            this.shift = now - this.lastShiftTap < 400 ? "locked" : "once";
        } else if (this.shift === "once" && now - this.lastShiftTap < 400) {
            this.shift = "locked";
        } else {
            this.shift = "off";
        }
        this.lastShiftTap = now;
        this.showShift();
    }

    private showShift(): void {
        for (const s of this.node.querySelectorAll(".shift")) {
            s.classList.toggle("on", this.shift !== "off");
            s.classList.toggle("locked", this.shift === "locked");
        }
        this.node.classList.toggle("shifted", this.shift !== "off");
    }

    private press(pointerId: number, def: KeyDef, node: HTMLElement): void {
        this.lift(pointerId);
        let keys: string[];
        if (this.shift !== "off") {
            // Shifted characters are their own key names; other keys (arrows, BREAK...) get SHIFT held.
            keys = def.shifted !== undefined ? [def.shifted] : ["Shift", def.key];
            if (this.shift === "once") {
                this.shift = "off";
                this.showShift();
            }
        } else {
            keys = [def.key];
        }
        node.classList.add("down");
        const tap: Tap = {keys, node, queued: Date.now(), sent: 0, lifted: false, seen: 0, buffered: false, running: false, before: 0,
            matrix: MATRIX.get(keys[keys.length - 1])};
        this.taps.push(tap);
        this.byPointer.set(pointerId, tap);
        this.pump();
    }

    private lift(pointerId: number): void {
        const tap = this.byPointer.get(pointerId);
        if (tap !== undefined) {
            this.byPointer.delete(pointerId);
            tap.lifted = true;
            this.pump();
        }
    }

    // Whether to pace keys by watching Basic.
    private get paced(): boolean {
        return this.basic !== undefined && this.basic.isLevel2();
    }

    // Whether Basic's keyboard scan last saw this key down.
    private scanSees(tap: Tap): boolean {
        return this.paced && tap.matrix !== undefined &&
            (this.basic!.readMemory(SCAN_TABLE + tap.matrix[0]) & (1 << tap.matrix[1])) !== 0;
    }

    // Whether the next key can go: Basic has seen the last one and the program has taken it.
    private ready(next: Tap, now: number): boolean {
        const last = this.lastSent;
        if (last !== undefined && now - last.sent < MIN_GAP_MS) {
            return false;
        }
        if (!this.paced || last === undefined || now - Math.max(next.queued, last.sent) >= MAX_QUEUE_MS) {
            return true;
        }
        if (last.seen === 0) {
            // Basic hasn't seen it: a machine-language program may be reading the keyboard itself.
            return now - last.sent >= UNSEEN_MS;
        }
        // While a program runs, a key goes to 4099h, and INKEY$ takes it from there.
        const inkey = this.basic!.readMemory(INKEY_KEY);
        if (inkey !== 0 && inkey !== last.before) {
            // It's there; wait for the program to take it.
            return false;
        }
        if (!last.buffered && now - last.seen < (last.running ? BUFFER_MS : MIN_GAP_MS)) {
            // It may still be on its way there.
            return false;
        }
        // The same key again: wait until Basic has seen it let go.
        return !this.scanSees(next);
    }

    // Send queued presses and due releases; check again shortly while any are left.
    private pump(): void {
        window.clearTimeout(this.timer);
        const now = Date.now();
        for (const tap of this.taps) {
            if (tap.sent !== 0 && tap.seen === 0 && this.scanSees(tap)) {
                tap.seen = now;
            }
            if (tap === this.lastSent && this.paced) {
                const inkey = this.basic!.readMemory(INKEY_KEY);
                if (inkey !== 0 && inkey !== tap.before) {
                    tap.buffered = true;
                }
                if ((this.basic!.readMemory(CURRENT_LINE) & this.basic!.readMemory(CURRENT_LINE + 1)) !== 0xFF) {
                    tap.running = true;
                }
            }
        }
        // Presses go in order.
        const next = this.taps.find(t => t.sent === 0);
        if (next !== undefined && this.ready(next, now)) {
            for (const key of next.keys) {
                this.keyboard.keyEvent(key, true);
            }
            next.sent = now;
            next.before = this.paced ? this.basic!.readMemory(INKEY_KEY) : 0;
            this.lastSent = next;
        }
        // A key is let go once the finger has lifted, it's been down long enough, and Basic
        // has seen it.
        for (let i = this.taps.length - 1; i >= 0; i--) {
            const tap = this.taps[i];
            if (tap.lifted) {
                tap.node.classList.remove("down");
            }
            if (tap.sent !== 0 && tap.lifted && now - tap.sent >= MIN_HOLD_MS &&
                (tap.seen !== 0 || !this.paced || tap.matrix === undefined || now - tap.sent >= UNSEEN_MS)) {
                for (const key of [...tap.keys].reverse()) {
                    this.keyboard.keyEvent(key, false);
                }
                this.taps.splice(i, 1);
            }
        }
        if (this.taps.length > 0) {
            this.timer = window.setTimeout(() => this.pump(), 10);
        }
    }
}
