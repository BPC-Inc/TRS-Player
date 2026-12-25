/*
 * The plugin's settings page in WordPress: reads the ROM files a site's owner chooses,
 * joins those of a ROM that is in two chips, and sends the whole ROM to the site.
 * By Steve Brown of 80retro.com with a solid assist from Claude.
 * Copyright (C) 2026 Steve Brown. MIT License.
 */
import { addRomFile, RomParts } from "./rom";

const input = document.getElementById("trs80-rom-files") as HTMLInputElement;
const message = document.getElementById("trs80-rom-message") as HTMLParagraphElement;
const form = input.form!;
const field = (name: string): HTMLInputElement => form.elements.namedItem(name) as HTMLInputElement;

let parts: RomParts = {};

input.addEventListener("change", async () => {
    try {
        for (const file of [...input.files ?? []]) {
            parts = addRomFile(parts, new Uint8Array(await file.arrayBuffer()));
        }
    } catch (error) {
        message.textContent = (error as Error).message;
        input.value = "";
        return;
    }
    input.value = "";
    if (!parts.rom) {
        message.textContent = parts.first
            ? "That's the first of the Model I's two ROM chips. Now choose the second, which usually has \"b\" in its name."
            : "That's the second of the Model I's two ROM chips. Now choose the first, which usually has \"a\" in its name.";
        return;
    }
    message.textContent = "Saving…";
    field("rom").value = btoa(Array.from(parts.rom.bytes, code => String.fromCharCode(code)).join(""));
    field("model").value = String(parts.rom.model);
    form.submit();
});
