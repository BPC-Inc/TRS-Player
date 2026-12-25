/*
 * Draws the screen on a canvas.
 * By Steve Brown of 80retro.com with a solid assist from Claude.
 * Copyright (C) 2026 Steve Brown. MIT License.
 */
import { CELL_HEIGHT, CELL_WIDTH, Font, makeFont } from "./font";
import { Machine } from "./machine";

export type Color = "white" | "green" | "amber";

export const PHOSPHOR: Record<Color, [number, number, number]> = {
    white: [226, 232, 240],
    green: [74, 246, 120],
    amber: [255, 184, 64],
};
/** Between the dots the canvas is clear, so that the page's color shows, and its glow follows the dots. */
const CLEAR = 0;
/** Each line of dots is drawn twice, so that the picture has the shape of the real one. */
const LINE_HEIGHT = 2;
/** How bright the second of the two is, compared with the first, on a screen with scan lines. */
const BETWEEN_LINES = 0.65;
/** With 24 lines of text there is room for ten lines of dots in each. The first in the drawings is empty. */
const LOW_CELL_HEIGHT = 10, LOW_CELL_TOP = 1;
/** Codes from here on are blocks, which fill their place from the top. */
const FIRST_BLOCK = 0x80;

export class Display {
    private readonly context: CanvasRenderingContext2D;
    private image!: ImageData;
    private pixels!: Uint32Array;
    private font: Font = makeFont(false);
    private machine?: Machine;
    private drawnVersion = -1;
    /** The dots' color, and the same on the second time that a line is drawn. */
    private lit = 0;
    private litBetween = 0;

    /** @param scanLines whether to show the gaps between a tube's lines */
    constructor(private readonly canvas: HTMLCanvasElement, private readonly scanLines = false) {
        this.context = canvas.getContext("2d")!;
        this.resize(64 * CELL_WIDTH, 16 * CELL_HEIGHT * LINE_HEIGHT);
        this.setColor("white");
    }

    /** Both sizes have the same shape, so the page shows them equally large. */
    private resize(width: number, height: number): void {
        this.canvas.width = width;
        this.canvas.height = height;
        this.image = this.context.createImageData(width, height);
        this.pixels = new Uint32Array(this.image.data.buffer);
    }

    /** A color as the canvas stores it, whichever way round this computer keeps its bytes. */
    private pixel([red, green, blue]: number[]): number {
        return new Uint32Array(Uint8Array.of(red, green, blue, 255).buffer)[0];
    }

    setColor(color: Color): void {
        const brightness = this.scanLines ? BETWEEN_LINES : 1;
        this.lit = this.pixel(PHOSPHOR[color]);
        this.litBetween = this.pixel(PHOSPHOR[color].map(part => part * brightness));
        this.drawnVersion = -1;
    }

    show(machine: Machine): void {
        this.machine = machine;
        this.font = makeFont(machine.model === 1);
        this.drawnVersion = -1;
    }

    /** Draws the screen again if it has changed. */
    update(): void {
        const machine = this.machine;
        if (!machine || machine.screenVersion === this.drawnVersion) return;
        this.drawnVersion = machine.screenVersion;
        const { columns, rows } = machine.screenSize, { screen } = machine;
        const cellHeight = rows > 16 ? LOW_CELL_HEIGHT : CELL_HEIGHT;
        const width = columns * CELL_WIDTH, height = rows * cellHeight * LINE_HEIGHT;
        if (this.image.width !== width || this.image.height !== height) this.resize(width, height);
        const dotWidth = machine.wide ? 2 : 1;
        for (let row = 0; row < rows; row++) {
            for (let column = 0; column < columns; column += dotWidth) {
                const code = screen[row * columns + column];
                const isInverse = machine.canInvert && code >= 0x80;
                this.drawCharacter(isInverse ? code & 0x7F : code, isInverse, row * cellHeight, column, dotWidth, cellHeight);
            }
        }
        this.context.putImageData(this.image, 0, 0);
    }

    private drawCharacter(code: number, isInverse: boolean, top: number, column: number, dotWidth: number, height: number): void {
        const { width } = this.image;
        const first = code * CELL_HEIGHT + (height === LOW_CELL_HEIGHT && code < FIRST_BLOCK ? LOW_CELL_TOP : 0);
        const inverse = isInverse ? 0xFF : 0;
        for (let y = 0; y < height; y++) {
            const bits = this.font[first + y] ^ inverse;
            let at = (top + y) * LINE_HEIGHT * width + column * CELL_WIDTH;
            for (let x = 0; x < CELL_WIDTH * dotWidth; x++, at++) {
                const isLit = bits & 0x80 >> Math.floor(x / dotWidth);
                this.pixels[at] = isLit ? this.lit : CLEAR;
                this.pixels[at + width] = isLit ? this.litBetween : CLEAR;
            }
        }
    }
}
