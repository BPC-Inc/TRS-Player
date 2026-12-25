"use strict";
(() => {
  // src/program.ts
  var WORDS = "END FOR RESET SET CLS CMD RANDOM NEXT DATA INPUT DIM READ LET GOTO RUN IF RESTORE GOSUB RETURN REM STOP ELSE TRON TROFF DEFSTR DEFINT DEFSNG DEFDBL LINE EDIT ERROR RESUME OUT ON OPEN FIELD GET PUT CLOSE LOAD MERGE NAME KILL LSET RSET SAVE SYSTEM LPRINT DEF POKE PRINT CONT LIST LLIST DELETE AUTO CLEAR CLOAD CSAVE NEW TAB( TO FN USING VARPTR USR ERL ERR STRING$ INSTR POINT TIME$ MEM INKEY$ THEN NOT STEP + - * / [ AND OR > = < SGN INT ABS FRE INP POS SQR RND LOG EXP COS SIN TAN ATN PEEK CVI CVS CVD EOF LOC LOF MKI$ MKS$ MKD$ CINT CSNG CDBL FIX LEN STR$ VAL ASC CHR$ LEFT$ RIGHT$ MID$ '".split(" ");
  var token = (word) => 128 + WORDS.indexOf(word);
  var DATA = token("DATA");
  var REM = token("REM");
  var PRINT = token("PRINT");
  var ELSE = token("ELSE");
  var QUOTE_REM = token("'");
  function readCommandFile(bytes) {
    const blocks = [];
    let at = 0;
    while (at + 2 <= bytes.length) {
      const type = bytes[at];
      let length = bytes[at + 1] || 256;
      if (type === 1 && length < 3) length += 256;
      const body = bytes.subarray(at + 2, at + 2 + length);
      at += 2 + length;
      if (type === 1 || type === 2) {
        if (body.length < (type === 1 ? length : 2)) break;
        const address = body[0] | body[1] << 8;
        if (type === 2) return { kind: "machine", blocks, start: address, fromDisk: true };
        blocks.push({ address, bytes: body.slice(2) });
      }
    }
    throw new Error("This machine-language file is cut short: it has no start address.");
  }

  // src/rom.ts
  var MODEL_1_SIZE = 12288;
  var MODEL_3_SIZE = 14336;
  var BANK = 8192;
  var SECOND_SIZE = 4096;
  var FIRST_CHIP = [243, 175, 195, 116, 6];
  var SECOND_CHIP = [45, 56, 2, 30, 38];
  function findChip(file, beginning, size) {
    for (let at = 0; at + size <= file.length; at += BANK) {
      if (beginning.every((byte, i) => file[at + i] === byte)) return file.slice(at, at + size);
    }
    return void 0;
  }
  function readModelAFile(file) {
    let blocks;
    try {
      blocks = readCommandFile(file).blocks;
    } catch {
      return void 0;
    }
    if (blocks[0]?.address !== 0) return void 0;
    const rom = new Uint8Array(MODEL_3_SIZE).fill(255);
    for (const { address, bytes } of blocks) {
      if (address + bytes.length > MODEL_3_SIZE) return void 0;
      rom.set(bytes, address);
    }
    return rom;
  }
  function addRomFile(parts2, file) {
    if (file.length === MODEL_1_SIZE) return { rom: { bytes: file, model: 1 } };
    const newFirst = findChip(file, FIRST_CHIP, BANK);
    const newSecond = findChip(file, SECOND_CHIP, SECOND_SIZE);
    const isWhole = !newFirst && (!newSecond || file[0] === 243);
    if (file.length === MODEL_3_SIZE || file.length === 16384 && isWhole) {
      return { rom: { bytes: file.slice(0, MODEL_3_SIZE), model: 3 } };
    }
    const first = newFirst ?? parts2.first;
    const second = newSecond ?? parts2.second;
    if (first !== parts2.first || second !== parts2.second) {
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

  // src/rom-settings.ts
  var input = document.getElementById("trs80-rom-files");
  var message = document.getElementById("trs80-rom-message");
  var form = input.form;
  var field = (name) => form.elements.namedItem(name);
  var parts = {};
  input.addEventListener("change", async () => {
    try {
      for (const file of [...input.files ?? []]) {
        parts = addRomFile(parts, new Uint8Array(await file.arrayBuffer()));
      }
    } catch (error) {
      message.textContent = error.message;
      input.value = "";
      return;
    }
    input.value = "";
    if (!parts.rom) {
      message.textContent = parts.first ? `That's the first of the Model I's two ROM chips. Now choose the second, which usually has "b" in its name.` : `That's the second of the Model I's two ROM chips. Now choose the first, which usually has "a" in its name.`;
      return;
    }
    message.textContent = "Saving…";
    field("rom").value = btoa(Array.from(parts.rom.bytes, (code) => String.fromCharCode(code)).join(""));
    field("model").value = String(parts.rom.model);
    form.submit();
  });
})();
