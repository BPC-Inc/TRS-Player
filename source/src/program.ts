/*
 * Reading program files: BASIC listings, tokenized BASIC, /CMD machine-language files and
 * cassette images.
 * By Steve Brown of 80retro.com with a solid assist from Claude.
 * Copyright (C) 2026 Steve Brown. MIT License.
 */

export interface BasicLine {
    number: number;
    /** The line as BASIC keeps it in memory, without its number and closing zero. */
    code: Uint8Array;
}

export interface BasicProgram {
    kind: "basic";
    lines: BasicLine[];
}

export interface MachineProgram {
    kind: "machine";
    blocks: { address: number; bytes: Uint8Array }[];
    start: number;
    /** Whether it was made for a disk system, and so may call one. */
    fromDisk: boolean;
}

export type Program = BasicProgram | MachineProgram;

/** Level II BASIC's words, whose tokens run from 80 to FB. */
export const WORDS = (
    "END FOR RESET SET CLS CMD RANDOM NEXT DATA INPUT DIM READ LET GOTO RUN IF " +
    "RESTORE GOSUB RETURN REM STOP ELSE TRON TROFF DEFSTR DEFINT DEFSNG DEFDBL LINE EDIT ERROR RESUME " +
    "OUT ON OPEN FIELD GET PUT CLOSE LOAD MERGE NAME KILL LSET RSET SAVE SYSTEM LPRINT " +
    "DEF POKE PRINT CONT LIST LLIST DELETE AUTO CLEAR CLOAD CSAVE NEW TAB( TO FN USING " +
    "VARPTR USR ERL ERR STRING$ INSTR POINT TIME$ MEM INKEY$ THEN NOT STEP + - * " +
    "/ [ AND OR > = < SGN INT ABS FRE INP POS SQR RND LOG " +
    "EXP COS SIN TAN ATN PEEK CVI CVS CVD EOF LOC LOF MKI$ MKS$ MKD$ CINT " +
    "CSNG CDBL FIX LEN STR$ VAL ASC CHR$ LEFT$ RIGHT$ MID$ '"
).split(" ");

const token = (word: string): number => 0x80 + WORDS.indexOf(word);
const DATA = token("DATA"), REM = token("REM"), PRINT = token("PRINT"),
    ELSE = token("ELSE"), QUOTE_REM = token("'");
const TOKENIZED_MARK = 0xFF, LAST_LINE = 65529;

/** Turns the text of a BASIC line, after its number, into tokens as the ROM does. */
export function tokenize(text: string): Uint8Array {
    const code: number[] = [];
    let inString = false, inData = false, inRemark = false;
    for (let at = 0; at < text.length;) {
        const character = text[at];
        if (character === '"') inString = !inString;
        if (character === ":" && !inString) inData = false;
        if (inString || inData || inRemark || character === '"') {
            code.push(text.charCodeAt(at++));
            continue;
        }
        if (character === "?") {
            code.push(PRINT);
            at++;
            continue;
        }
        // The first word in the list that fits wins, so INPUT is found before INP.
        const rest = text.substr(at, 7).toUpperCase().replace("^", "[");
        const found = WORDS.findIndex(word => rest.startsWith(word));
        if (found < 0) {
            code.push(character.toUpperCase().charCodeAt(0));
            at++;
            continue;
        }
        const value = 0x80 + found;
        // BASIC ends the statement in front of these two itself.
        if (value === ELSE) code.push(0x3A);
        if (value === QUOTE_REM) code.push(0x3A, REM);
        code.push(value);
        at += WORDS[found].length;
        inData = value === DATA;
        inRemark = value === REM || value === QUOTE_REM;
    }
    return Uint8Array.from(code);
}

function readListing(bytes: Uint8Array): BasicProgram {
    const ending = bytes.indexOf(0x1A);
    const text = Array.from(ending < 0 ? bytes : bytes.subarray(0, ending), code => String.fromCharCode(code)).join("");
    const lines = new Map<number, BasicLine>();
    for (const line of text.split(/\r\n|\r|\n/)) {
        if (!line.trim()) continue;
        const parts = /^\s*(\d+) ?(.*)$/.exec(line);
        const number = parts ? Number(parts[1]) : NaN;
        if (!parts || number > LAST_LINE) {
            throw new Error(`This isn't a BASIC program: a line starts with "${line.trim().slice(0, 20)}" and not a line number.`);
        }
        lines.set(number, { number, code: tokenize(parts[2]) });
    }
    if (!lines.size) throw new Error("This file has no BASIC lines in it.");
    return { kind: "basic", lines: [...lines.values()].sort((a, b) => a.number - b.number) };
}

function readTokenized(bytes: Uint8Array): BasicProgram {
    const lines: BasicLine[] = [];
    let at = 1;
    // Each line is a link to the next, the line number, the code and a zero.
    while (at + 4 <= bytes.length && (bytes[at] | bytes[at + 1])) {
        const end = bytes.indexOf(0, at + 4);
        if (end < 0) break;
        lines.push({ number: bytes[at + 2] | bytes[at + 3] << 8, code: bytes.slice(at + 4, end) });
        at = end + 1;
    }
    if (!lines.length) throw new Error("This file has no BASIC lines in it.");
    return { kind: "basic", lines };
}

/** Reads a /CMD file: blocks of memory, then the address to start at. */
export function readCommandFile(bytes: Uint8Array): MachineProgram {
    const blocks: MachineProgram["blocks"] = [];
    let at = 0;
    while (at + 2 <= bytes.length) {
        const type = bytes[at];
        let length = bytes[at + 1] || 256;
        // A block's length counts its two address bytes, so 1 and 2 stand for 257 and 258.
        if (type === 0x01 && length < 3) length += 256;
        const body = bytes.subarray(at + 2, at + 2 + length);
        at += 2 + length;
        if (type === 0x01 || type === 0x02) {
            if (body.length < (type === 0x01 ? length : 2)) break;
            const address = body[0] | body[1] << 8;
            if (type === 0x02) return { kind: "machine", blocks, start: address, fromDisk: true };
            blocks.push({ address, bytes: body.slice(2) });
        }
    }
    throw new Error("This machine-language file is cut short: it has no start address.");
}

// Bytes that mark the parts of a cassette, after its leader.
const TAPE_SYNC = 0xA5, TAPE_BASIC = 0xD3, TAPE_SYSTEM = 0x55, TAPE_BLOCK = 0x3C, TAPE_START = 0x78;
const TAPE_NAME_LENGTH = 6;
/** A tape starts with the same byte over and over, usually 256 times. */
const LONGEST_LEADER = 1024;

/** Reads the bytes a cassette holds, as BASIC's CLOAD or SYSTEM command would. */
function readTape(bytes: Uint8Array): Program {
    const at = bytes.indexOf(TAPE_SYNC) + 1;
    if (at > 0 && bytes[at] === TAPE_BASIC) {
        // Three marks and a one-letter name come before the program.
        return readTokenized(Uint8Array.of(TOKENIZED_MARK, ...bytes.subarray(at + 4)));
    }
    if (at > 0 && bytes[at] === TAPE_SYSTEM) return readSystemTape(bytes, at + 1 + TAPE_NAME_LENGTH);
    throw new Error("The emulator can't read this kind of cassette image.");
}

function readSystemTape(bytes: Uint8Array, at: number): MachineProgram {
    const blocks: MachineProgram["blocks"] = [];
    while (bytes[at] === TAPE_BLOCK) {
        const length = bytes[at + 1] || 256, end = at + 4 + length;
        const block = bytes.slice(at + 4, end);
        const sum = block.reduce((total, byte) => total + byte, bytes[at + 2] + bytes[at + 3]);
        if (end >= bytes.length || (sum & 0xFF) !== bytes[end]) throw new Error("This cassette image is damaged.");
        blocks.push({ address: bytes[at + 2] | bytes[at + 3] << 8, bytes: block });
        at = end + 1;
    }
    if (bytes[at] !== TAPE_START || at + 2 >= bytes.length) throw new Error("This cassette image is cut short.");
    return { kind: "machine", blocks, start: bytes[at + 1] | bytes[at + 2] << 8, fromDisk: false };
}

/**
 * What a file without a usual ending is, going by how it starts. Another plugin can pass a program
 * on from memory, where files have no names.
 */
function guessKind(bytes: Uint8Array): "command" | "tape" | "basic" {
    const first = bytes[0], start = bytes.subarray(0, LONGEST_LEADER);
    // A listing starts with a digit, or perhaps an empty line or spaces.
    if (first === TOKENIZED_MARK || first === 0x09 || first === 0x0A || first === 0x0D) return "basic";
    if (first > 0 && first < 0x20) return "command";
    const leader = start.findIndex(byte => byte !== first);
    return (first === 0 || first === 0x55) && start[leader] === TAPE_SYNC ? "tape" : "basic";
}

/** @param name tells what kind of file it is, or if it has none of the usual endings its contents do */
export function readProgram(name: string, bytes: Uint8Array): Program {
    const kind = /\.cmd$/i.test(name) ? "command" : /\.cas$/i.test(name) ? "tape"
        : /\.(bas|txt)$/i.test(name) ? "basic" : guessKind(bytes);
    if (kind === "command") return readCommandFile(bytes);
    if (kind === "tape") return readTape(bytes);
    if (/\.(dsk|jv1|jv3|dmk)$/i.test(name)) throw new Error("That's a disk image. Use Add disk files for it.");
    return bytes[0] === TOKENIZED_MARK ? readTokenized(bytes) : readListing(bytes);
}

/** Lays a program out as it sits in memory from an address on, ending with a zero link. */
export function basicImage(program: BasicProgram, start: number): Uint8Array {
    const image: number[] = [];
    for (const { number, code } of program.lines) {
        const next = start + image.length + code.length + 5;
        image.push(next & 0xFF, next >> 8, number & 0xFF, number >> 8, ...code, 0);
    }
    image.push(0, 0);
    return Uint8Array.from(image);
}
