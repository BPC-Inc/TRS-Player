/*
 * Making a complete ROM from the files a person has.
 * By Steve Brown of 80retro.com with a solid assist from Claude.
 * Copyright (C) 2026 Steve Brown. MIT License.
 *
 * A Model I keeps its 12K ROM in two chips, of 8K and 4K, so it is often passed around as two
 * files. Files made for bigger replacement chips hold several versions, 8K apart.
 */
import { Model } from "./machine";
import { readCommandFile } from "./program";

const MODEL_1_SIZE = 0x3000, MODEL_3_SIZE = 0x3800, BANK = 0x2000, SECOND_SIZE = 0x1000;
/** How the two chips of Level II BASIC start, in every version of it. */
const FIRST_CHIP = [0xF3, 0xAF, 0xC3, 0x74, 0x06], SECOND_CHIP = [0x2D, 0x38, 0x02, 0x1E, 0x26];

export interface Rom {
    bytes: Uint8Array;
    model: Model;
}

/** The chips collected so far, and the whole ROM once there is one. */
export interface RomParts {
    first?: Uint8Array;
    second?: Uint8Array;
    rom?: Rom;
}

/** The part of a file that starts a certain way, looking every 8K. */
function findChip(file: Uint8Array, beginning: number[], size: number): Uint8Array | undefined {
    for (let at = 0; at + size <= file.length; at += BANK) {
        if (beginning.every((byte, i) => file[at + i] === byte)) return file.slice(at, at + size);
    }
    return undefined;
}

/**
 * The ROM in a MODELA/III file, which is a program that a Model 4P loads in place of a ROM, or
 * nothing if the file isn't one.
 */
function readModelAFile(file: Uint8Array): Uint8Array | undefined {
    let blocks;
    try {
        blocks = readCommandFile(file).blocks;
    } catch {
        return undefined;
    }
    if (blocks[0]?.address !== 0) return undefined;
    const rom = new Uint8Array(MODEL_3_SIZE).fill(0xFF);
    for (const { address, bytes } of blocks) {
        if (address + bytes.length > MODEL_3_SIZE) return undefined;
        rom.set(bytes, address);
    }
    return rom;
}

/** Adds a file to the parts. Throws if it isn't a ROM we can use. */
export function addRomFile(parts: RomParts, file: Uint8Array): RomParts {
    if (file.length === MODEL_1_SIZE) return { rom: { bytes: file, model: 1 } };
    const newFirst = findChip(file, FIRST_CHIP, BANK);
    const newSecond = findChip(file, SECOND_CHIP, SECOND_SIZE);
    // The Model III's BASIC has the start of the Model I's second chip in it, but that chip
    // itself never begins with a DI instruction as a whole ROM does. Some files of the Model
    // III's ROM run on over the keyboard and screen addresses, to 16K.
    const isWhole = !newFirst && (!newSecond || file[0] === 0xF3);
    if (file.length === MODEL_3_SIZE || file.length === 0x4000 && isWhole) {
        return { rom: { bytes: file.slice(0, MODEL_3_SIZE), model: 3 } };
    }
    const first = newFirst ?? parts.first;
    const second = newSecond ?? parts.second;
    if (first !== parts.first || second !== parts.second) {
        if (!first || !second) return { first, second };
        const bytes = new Uint8Array(MODEL_1_SIZE);
        bytes.set(first);
        bytes.set(second, BANK);
        return { rom: { bytes, model: 1 } };
    }
    const modelA = readModelAFile(file);
    if (modelA) return { rom: { bytes: modelA, model: 3 } };
    throw new Error("That isn't a ROM the emulator knows. It needs Level II BASIC for the Model I, or the Model III's ROM, which can be a MODELA/III file. If you chose a .zip file, unzip it first.");
}
