/*
 * The page inside TRS-80 Player's frame or popup. The plugin puts a program's settings in the
 * address: file, model, ram, color, kbd, fullscreen and start, and what the site chose: look, background, disks, rom, where to
 * get the site's ROMs, and saves, where the site keeps what everyone writes on a disk.
 * By Steve Brown of 80retro.com with a solid assist from Claude.
 * Copyright (C) 2026 Steve Brown. MIT License.
 */
import { Color, Display, PHOSPHOR } from "./display";
import { HostKeyboard } from "./host-keyboard";
import { hasTakenKey, Launcher } from "./launcher";
import { Machine, Model } from "./machine";
import { Pace } from "./pace";
import { Program, readProgram } from "./program";
import { Saves } from "./saves";
import { Speaker } from "./speaker";
import { Taps } from "./taps";
import { TouchKeyboard } from "./touch-keyboard";

/** Longest stretch to catch up on after the page was held up, in seconds. */
const LONGEST_FRAME = 0.1;
/** How long the buttons stay after the mouse moves or a tap on the screen, in milliseconds. */
const TOOLS_TIME = 4000;
/** The same while the colors are open. */
const COLORS_TIME = 15000;
/** Dark enough for the text in every color. */
const BACKGROUNDS = [
    { name: "Nearly black", color: "#0c0e10" },
    { name: "Gray green", color: "#374441" },
    { name: "Dark green", color: "#12301f" },
    { name: "Dark blue", color: "#14284b" },
    { name: "Dark brown", color: "#33241a" },
];
/** Where the browser keeps the player's favorite background, for the whole site. */
const FAVORITE = "trs80-emulator-background";
const ERASE = "Erase saves", ERASE_FOR_SURE = "Erase them?";
const DISK_FILE = /\.(dsk|jv1|jv3|dmk)$/i;

const element = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const settings = new URLSearchParams(location.search);
const canvas = element<HTMLCanvasElement>("screen"), stage = element("stage"), message = element("message");
const colorMenu = element<HTMLSelectElement>("color"), runButton = element("run");
const eraseButton = element("erase");
/** The site's look: silver, cream, or a glowing tube in green or amber. */
const look = settings.get("look") ?? "silver", isTube = look === "green" || look === "amber";
document.body.dataset.look = look;
const display = new Display(canvas, isTube);
const speaker = new Speaker(element("sound"));

const model: Model = settings.get("model") === "3" ? 3 : settings.get("model") === "4" ? 4 : 1;
/** A Model 4 starts as a Model III, with the same ROM. Its own system comes from a disk. */
const romModel = model === 4 ? 3 : model;
const hostKeyboard = new HostKeyboard(canvas, () => machine?.keyboard, model === 4);
const memoryBytes = (Number(settings.get("ram")) || 48) * 1024;

let machine: Machine | undefined;
let launcher: Launcher | undefined;
let taps: Taps | undefined;
let pace: Pace | undefined;
let rom: Uint8Array;
let program: Program | undefined;
let saves: Saves | undefined;

function say(text: string, isError = false): void {
    message.textContent = text;
    message.hidden = !text;
    message.classList.toggle("error", isError);
}

// ---- Loading ----

async function load(address: URL, what: string): Promise<Uint8Array> {
    let response: Response;
    try {
        response = await fetch(address);
    } catch {
        throw new Error(`${what} couldn't be loaded from ${address.host}. Another site has to allow this one to use its files.`);
    }
    if (!response.ok) throw new Error(`${what} couldn't be loaded (error ${response.status}).`);
    return new Uint8Array(await response.arrayBuffer());
}

async function loadRom(): Promise<Uint8Array> {
    const name = `Model ${"I".repeat(romModel)}`;
    // Only this site's own, so that nobody can make a link that runs something else as its ROM.
    const address = new URL(settings.get("rom") ?? "", location.href);
    if (!settings.get("rom") || address.origin !== location.origin) throw new Error("This page was opened without the site's ROM.");
    address.searchParams.set("model", String(romModel));
    const response = await fetch(address);
    if (response.status === 404) {
        throw new Error(`This site has no ${name} ROM yet. Its owner can add one in the plugin's settings.`);
    }
    if (!response.ok) throw new Error(`The ${name} ROM couldn't be loaded (error ${response.status}).`);
    return new Uint8Array(await response.arrayBuffer());
}

async function loadFile(): Promise<void> {
    const file = settings.get("file");
    if (!file) return;
    const address = new URL(file, location.href);
    // FreHD Explorer passes programs on as blobs: files in the browser's memory, which only pages
    // of this site can read.
    const isBlob = address.protocol === "blob:" && address.origin === location.origin;
    if (!isBlob && !/^https?:$/.test(address.protocol)) throw new Error("The program's address isn't a web address.");
    const name = isBlob ? "" : decodeURIComponent(address.pathname.split("/").pop() ?? "");
    const bytes = await load(address, name || "The program");
    if (!DISK_FILE.test(name)) {
        program = readProgram(name, bytes);
        return;
    }
    const site = settings.get("saves") ? new URL(settings.get("saves")!, location.href) : undefined;
    saves = new Saves(bytes, address, site?.origin === location.origin ? site : undefined, text => say(text, true));
}

// ---- Running ----

async function start(): Promise<void> {
    // Nothing may be written while the saves are loading.
    machine = undefined;
    await saves?.load();
    const disk = saves?.disk;
    machine = new Machine(rom, model, disk && [disk], memoryBytes);
    launcher = new Launcher(machine, program);
    launcher.done = disk !== undefined;
    const running = machine;
    taps = new Taps(machine.keyboard, () => hasTakenKey(running), machine.clockRate, machine.keyboard.hold);
    pace = new Pace(machine, settings.get("disks") !== "original", () => taps?.update(running.cpu.clock));
    hostKeyboard.clear();
    display.show(machine);
    say(model === 1 && disk?.startsInDoubleDensity
        ? "This disk is in double density, which a Model I can't start from. Set the program to Model III." : "");
}

/** Whether the ROM and the program are here, and whether the computer is just being started. */
let isLoaded = false, isStarting = false;
let previous = performance.now();

function frame(now: number): void {
    const elapsed = Math.min(LONGEST_FRAME, Math.max(0, (now - previous) / 1000));
    previous = now;
    if (machine) {
        pace?.run(elapsed);
        try {
            launcher?.update();
        } catch (error) {
            say((error as Error).message, true);
        }
        saves?.update(now);
        eraseButton.hidden = !saves?.hasOwn || saves.isShared;
        speaker.play(machine, pace?.hurried);
        display.update();
    }
    requestAnimationFrame(frame);
}

async function run(): Promise<void> {
    runButton.hidden = true;
    canvas.focus();
    say("Loading…");
    try {
        [rom] = await Promise.all([loadRom(), loadFile()]);
        isLoaded = true;
    } catch (error) {
        say((error as Error).message, true);
        return;
    }
    await restart();
}

async function restart(): Promise<void> {
    if (!isLoaded || isStarting) return;
    isStarting = true;
    try {
        await start();
    } catch (error) {
        say((error as Error).message, true);
    }
    isStarting = false;
}

document.addEventListener("visibilitychange", () => {
    if (document.hidden) saves?.keep();
});
window.addEventListener("pagehide", () => saves?.keep());

// ---- Buttons ----

element("reset").addEventListener("click", () => {
    restart();
    canvas.focus();
});
eraseButton.addEventListener("click", async () => {
    if (eraseButton.textContent === ERASE) {
        eraseButton.textContent = ERASE_FOR_SURE;
        showTools(true);
        return;
    }
    eraseButton.textContent = ERASE;
    canvas.focus();
    machine = undefined;
    await saves?.erase();
    restart();
});
eraseButton.addEventListener("blur", () => {
    eraseButton.textContent = ERASE;
});
element("sound").addEventListener("click", () => canvas.focus());
colorMenu.addEventListener("change", () => {
    setColor(colorMenu.value as Color);
    canvas.focus();
});

function setColor(color: Color): void {
    display.setColor(color);
    canvas.style.setProperty("--glow", PHOSPHOR[color].join(" "));
}

let toolsTimer = 0;

/*
 * Only the timer decides when the buttons go. A phone can leave a button hovered long after the
 * tap, so a hover must not keep them there.
 */
function showTools(shown: boolean): void {
    stage.classList.toggle("active", shown);
    clearTimeout(toolsTimer);
    if (!shown) showColors(false);
    // The browser's own window for picking a color closes if its button goes.
    else if (!isPicking) toolsTimer = window.setTimeout(() => showTools(isTabbingTools()), colorPanel.hidden ? TOOLS_TIME : COLORS_TIME);
}

/** Whether someone without a mouse has moved to one of the buttons with the Tab key. */
function isTabbingTools(): boolean {
    return element("tools").querySelector(":is(button, input, select):focus-visible") !== null;
}

stage.addEventListener("pointermove", event => {
    if (event.pointerType === "mouse") showTools(true);
});
stage.addEventListener("pointerleave", event => {
    if (event.pointerType === "mouse" && colorPanel.hidden) showTools(false);
});
canvas.addEventListener("pointerdown", event => {
    if (event.pointerType !== "mouse") showTools(!stage.classList.contains("active"));
});

const colorPanel = element("colors"), colorsButton = element("colors-button");
const ownBackground = element<HTMLInputElement>("own-background");
let isPicking = false;

function showColors(shown: boolean): void {
    colorPanel.hidden = !shown;
    colorsButton.setAttribute("aria-expanded", String(shown));
}

colorsButton.addEventListener("click", () => {
    showColors(colorPanel.hidden);
    showTools(true);
    canvas.focus();
});
colorPanel.addEventListener("pointerdown", () => showTools(true));

// The background is the player's favorite if they have one, or else the site's.
const isColor = (text: string | null): text is string => /^#[0-9a-f]{6}$/i.test(text ?? "");
const siteSetting = `#${settings.get("background")}`;
const siteBackground = isColor(siteSetting) ? siteSetting : BACKGROUNDS[0].color;

function favorite(): string | undefined {
    try {
        const kept = localStorage.getItem(FAVORITE);
        return isColor(kept) ? kept : undefined;
    } catch {
        return undefined;
    }
}

function keepFavorite(color: string | undefined): void {
    try {
        if (color) localStorage.setItem(FAVORITE, color);
        else localStorage.removeItem(FAVORITE);
    } catch {
        // It lasts until the page closes.
    }
    showBackground(color);
}

const swatches = [{ name: "This site's color", color: undefined as string | undefined }, ...BACKGROUNDS].map(({ name, color }) => {
    const button = document.createElement("button");
    button.type = "button";
    button.title = name;
    button.setAttribute("aria-label", name);
    if (color) {
        button.className = "swatch";
        button.style.background = color;
    } else {
        button.textContent = "Default";
    }
    button.addEventListener("click", () => {
        keepFavorite(color);
        canvas.focus();
    });
    ownBackground.before(button);
    return { button, color };
});

function showBackground(own: string | undefined): void {
    const color = own ?? siteBackground;
    document.body.style.setProperty("--glass", color);
    ownBackground.value = color;
    for (const swatch of swatches) swatch.button.setAttribute("aria-pressed", String(swatch.color === own));
}

ownBackground.addEventListener("click", () => {
    isPicking = true;
    showTools(true);
});
ownBackground.addEventListener("input", () => showBackground(ownBackground.value));
ownBackground.addEventListener("change", () => {
    keepFavorite(ownBackground.value);
    canvas.focus();
});
for (const event of ["change", "blur"]) ownBackground.addEventListener(event, () => {
    isPicking = false;
    if (!colorPanel.hidden) showTools(true);
});
showBackground(favorite());
showTools(true);

// The page around this one gives the frame the focus.
window.addEventListener("focus", () => {
    if (document.activeElement === document.body) canvas.focus();
});

const touchKeyboard = element("keyboard"), keyboardButton = element("show-keyboard");
const keyboardSetting = settings.get("kbd") ?? "auto";

function showKeyboard(shown: boolean): void {
    touchKeyboard.hidden = !shown;
    document.body.classList.toggle("with-keyboard", shown);
    keyboardButton.setAttribute("aria-expanded", String(shown));
}

/** Stands in until there is a computer to type on. */
const idleTaps = new Machine(new Uint8Array(1), 1).keyboard;
new TouchKeyboard(touchKeyboard, () => taps ?? new Taps(idleTaps, () => true, 1, 0), model === 4);
keyboardButton.hidden = keyboardSetting === "off";
showKeyboard(keyboardSetting === "show" || keyboardSetting === "auto" && matchMedia("(pointer: coarse)").matches);
keyboardButton.addEventListener("click", () => {
    showKeyboard(touchKeyboard.hidden);
    canvas.focus();
});

// ---- Full screen ----

const fullScreenButton = element("full-screen");
const isFramed = window.parent !== window;
/** Whether the page around this one has stretched the frame over the whole window. */
let isStretched = false;

fullScreenButton.hidden = settings.get("fullscreen") === "off" || !document.fullscreenEnabled && !isFramed;
fullScreenButton.addEventListener("click", async () => {
    canvas.focus();
    if (document.fullscreenElement) {
        await document.exitFullscreen();
        return;
    }
    try {
        if (!isStretched && document.fullscreenEnabled) {
            await document.documentElement.requestFullscreen();
            return;
        }
    } catch {
        // The browser refused, so stretch the frame instead.
    }
    if (!isFramed) return;
    // TRS-80 Player's script on the page around this one listens for these.
    isStretched = !isStretched;
    window.parent.postMessage({ trs80: isStretched ? "maximize" : "restore" }, "*");
    fullScreenButton.setAttribute("aria-pressed", String(isStretched));
});
document.addEventListener("fullscreenchange", () => {
    fullScreenButton.setAttribute("aria-pressed", String(document.fullscreenElement !== null));
    showTools(false);
});

// ---- Starting ----

// A tube has its own color, whatever the program's is.
const color = isTube ? look : settings.get("color") ?? "";
if ([...colorMenu.options].some(option => option.value === color)) colorMenu.value = color;
setColor(colorMenu.value as Color);
runButton.addEventListener("click", run);
if (settings.get("start") === "auto") run();
else runButton.hidden = false;
requestAnimationFrame(frame);
