// TRS-80 player: embeds the emulator in a page and runs one program.
// Part of TRS-80 Player. Author: Steve Brown <steve@80retro.com> (https://stevebrown.net/)
// Copyright (C) 2026 Steve Brown. License: GPL-2.0-or-later (see LICENSE).
//
// URL parameters (all optional):
//   file   address of the program (.bas, .cas, .cmd, .dsk, .jv1, .jv3, .dmk), relative to this page
//   model  1, 3 or 4 (default 1)
//   scale  sharpness of the screen drawing, 1 to 3 (default 2); it always fills the window
//   ram    4, 16, 32 or 48 KB (default 48)
//   color  white, green or amber (default white)
//   start  "auto" to start without the click-to-start screen
//   kbd    on-screen keyboard: "auto" (default: shown on touch screens), "show", "hide",
//          or "off" (no keyboard button at all)
//   fullscreen  "off" to leave out the full-screen button
import {BasicLevel, CassettePlayer, Config, ModelType, Phosphor, RamSize, Trs80} from "trs80-emulator";
import {CanvasScreen, ControlPanel, PanelType, SettingsPanel, WebKeyboard} from "trs80-emulator-web";
// Not re-exported from the package index.
import {WebSoundPlayer} from "trs80-emulator-web/dist/WebSoundPlayer.js";
import {BasicProgram, decodeTrs80File, Trs80File} from "trs80-base";
import {BasicState, TouchKeyboard} from "./keyboard";

const params = new URLSearchParams(window.location.search);

function buildConfig(): Config {
    let config = Config.makeDefault();
    config = config.withModelType(({"3": ModelType.MODEL3, "4": ModelType.MODEL4} as Record<string, ModelType>)[params.get("model") ?? ""] ?? ModelType.MODEL1);
    config = config.withBasicLevel(BasicLevel.LEVEL2);
    const ram = ({"4": RamSize.RAM_4_KB, "16": RamSize.RAM_16_KB, "32": RamSize.RAM_32_KB} as Record<string, RamSize>)[params.get("ram") ?? ""];
    config = config.withRamSize(ram ?? RamSize.RAM_48_KB);
    const color = ({green: Phosphor.GREEN, amber: Phosphor.AMBER} as Record<string, Phosphor>)[params.get("color") ?? ""];
    config = config.withPhosphor(color ?? Phosphor.WHITE);
    return config.isValid() ? config : Config.makeDefault().withModelType(ModelType.MODEL1);
}

function showMessage(text: string): void {
    const node = document.getElementById("message");
    if (node !== null) {
        node.textContent = text;
        node.hidden = text === "";
    }
}

async function loadProgram(): Promise<Trs80File | undefined> {
    const url = params.get("file");
    if (url === null || url === "") {
        return undefined;
    }
    const response = await fetch(url);
    if (!response.ok) {
        throw new Error(`Couldn't download ${url} (${response.status} ${response.statusText})`);
    }
    const binary = new Uint8Array(await response.arrayBuffer());
    const filename = new URL(url, window.location.href).pathname.split("/").pop();
    const trs80File = decodeTrs80File(binary, filename);
    if (trs80File.error !== undefined) {
        throw new Error(`Couldn't read ${filename}: ${trs80File.error}`);
    }
    return trs80File;
}

function main(): void {
    const scale = Math.min(3, Math.max(1, parseFloat(params.get("scale") ?? "2") || 2));
    const screen = new CanvasScreen(scale);
    const keyboard = new WebKeyboard();
    const cassette = new CassettePlayer();
    const soundPlayer = new WebSoundPlayer();
    const trs80 = new Trs80(buildConfig(), screen, keyboard, cassette, soundPlayer);
    keyboard.configureKeyboard();
    if (params.get("debug") === "1") (window as any).trs80 = trs80;

    const holder = document.getElementById("screen")!;
    const stage = document.getElementById("stage")!;
    holder.append(screen.getNode());

    // Scale the screen to fill the space above the on-screen keyboard, keeping its shape.
    const fit = () => {
        holder.style.transform = "";
        const w = holder.offsetWidth, h = holder.offsetHeight;
        const sw = stage.clientWidth, sh = stage.clientHeight;
        if (w > 0 && h > 0 && sw > 0 && sh > 0) {
            const k = Math.min(sw / w, sh / h);
            holder.style.transform = `scale(${k})`;
        }
    };
    window.addEventListener("resize", fit);

    // On touch screens there's no hover, so a tap on the screen shows the reset/settings/sound
    // buttons for a few seconds. (Until then they ignore taps, so they can't be hit by accident.)
    const setUpTouchPanel = () => {
        document.body.classList.add("touch");
        let timer = 0;
        screen.getNode().addEventListener("click", e => {
            if ((e.target as Element).closest(".trs80-emulator-control-panel-panel") !== null) {
                return;
            }
            const show = !document.body.classList.contains("panel-open");
            document.body.classList.toggle("panel-open", show);
            window.clearTimeout(timer);
            if (show) {
                timer = window.setTimeout(() => document.body.classList.remove("panel-open"), 5000);
            }
        });
    };

    // Full screen. The player page itself goes full screen where the browser allows it (it
    // needs allow="fullscreen" on the iframe). Elsewhere (iPhones), the page around the player
    // stretches the popup or embedded player over the whole browser window instead.
    const fsToggle = document.getElementById("fs-toggle") as HTMLButtonElement;
    const doc = document as any;
    const root = document.documentElement as any;
    const inFrame = window.parent !== window;
    const canFullscreen = (document.fullscreenEnabled || doc.webkitFullscreenEnabled) === true &&
        (root.requestFullscreen !== undefined || root.webkitRequestFullscreen !== undefined);
    let maximized = false;
    const fullscreenElement = () => document.fullscreenElement ?? doc.webkitFullscreenElement ?? null;
    const showFullscreen = () => {
        const on = fullscreenElement() !== null || maximized;
        fsToggle.setAttribute("aria-pressed", String(on));
        fsToggle.title = on ? "Leave full screen" : "Full screen";
    };
    const maximize = (on: boolean) => {
        maximized = on;
        window.parent.postMessage({trs80: on ? "maximize" : "restore"}, "*");
        showFullscreen();
    };
    if (params.get("fullscreen") === "off" || (!canFullscreen && !inFrame)) {
        fsToggle.hidden = true;
    } else {
        fsToggle.addEventListener("click", async e => {
            e.stopPropagation();
            if (fullscreenElement() !== null) {
                await (document.exitFullscreen ?? doc.webkitExitFullscreen).call(document);
            } else if (maximized) {
                maximize(false);
            } else if (canFullscreen) {
                try {
                    await (root.requestFullscreen ?? root.webkitRequestFullscreen).call(root);
                } catch (error) {
                    if (inFrame) {
                        maximize(true);
                    }
                }
            } else {
                maximize(true);
            }
            showFullscreen();
        });
        document.addEventListener("fullscreenchange", showFullscreen);
        document.addEventListener("webkitfullscreenchange", showFullscreen);
    }

    // On-screen keyboard.
    // On the Model I and III, the keyboard paces itself by watching Level II Basic's keyboard
    // variables, so quick taps aren't lost.
    const basicState: BasicState = {
        isLevel2: () => trs80.getConfig().modelType !== ModelType.MODEL4 && trs80.getConfig().basicLevel === BasicLevel.LEVEL2,
        readMemory: address => trs80.readMemory(address),
    };
    const kbdMode = params.get("kbd") ?? "auto";
    const kbdHolder = document.getElementById("keyboard")!;
    const kbdToggle = document.getElementById("kbd-toggle") as HTMLButtonElement;
    let touchKeyboard: TouchKeyboard | undefined;
    const showKeyboard = (show: boolean) => {
        if (show && touchKeyboard === undefined) {
            touchKeyboard = new TouchKeyboard(keyboard, basicState);
            kbdHolder.append(touchKeyboard.node);
        }
        kbdHolder.hidden = !show;
        kbdToggle.setAttribute("aria-pressed", String(show));
        kbdToggle.title = show ? "Hide the keyboard" : "Show a keyboard";
        fit();
    };
    if (kbdMode === "off") {
        kbdToggle.remove();
        showKeyboard(false);
    } else {
        const touch = window.matchMedia("(pointer: coarse)").matches || navigator.maxTouchPoints > 0;
        showKeyboard(kbdMode === "show" || (kbdMode !== "hide" && touch));
        if (touch) {
            setUpTouchPanel();
            const start = document.getElementById("start");
            if (start !== null) {
                start.innerHTML = "<b>&#9654; Tap to run</b><span>Then use the keyboard below. Tap the screen for reset and settings.</span>";
            }
        }
        kbdToggle.addEventListener("click", e => {
            e.stopPropagation();
            showKeyboard(kbdHolder.hidden);
        });
    }

    // Whether the video memory (0x3C00, 1 KB on all models) shows this text, ignoring case:
    // the Model III ROM asks "Cass?" and the Model 4 ROM "Cass ?", both in lower case.
    const screenShows = (text: string): boolean => {
        let s = "";
        for (let i = 0; i < 1024; i++) {
            const c = trs80.readMemory(0x3C00 + i) & 0x7F;
            // The Model I without lower case shows 0x00-0x1F as upper-case letters.
            s += String.fromCharCode(c < 0x20 ? c + 0x40 : c);
        }
        return s.toUpperCase().includes(text.toUpperCase());
    };

    // Run a Basic program: answer the start-up questions, wait for READY, load it, type RUN.
    // (The packaged version only knows the Model III's start-up questions.)
    let runId = 0;
    const runBasicProgram = (basicProgram: BasicProgram) => {
        const id = ++runId;
        trs80.reset();
        const model1 = trs80.getConfig().modelType === ModelType.MODEL1;
        const level1 = model1 && trs80.getConfig().basicLevel === BasicLevel.LEVEL1;
        const deadline = Date.now() + 20000;
        let answered = false;
        const poll = () => {
            if (id !== runId) {
                return;
            }
            if (!answered && (level1 || screenShows("SIZE?") || screenShows("CASS"))) {
                // Level I Basic asks nothing; Level II Model I asks MEMORY SIZE?;
                // Model III and 4 ask Cass? and Memory size?.
                answered = true;
                if (!level1) {
                    keyboard.simulateKeyboardText(model1 ? "\n" : "\n\n");
                }
            }
            if (answered && screenShows("READY")) {
                trs80.loadBasicProgram(basicProgram);
                keyboard.simulateKeyboardText("RUN\n");
            } else if (Date.now() < deadline) {
                setTimeout(poll, 100);
            } else {
                showMessage("Timed out waiting for the READY prompt.");
            }
        };
        setTimeout(poll, 300);
    };

    let program: Trs80File | undefined = undefined;
    const runProgram = () => {
        runId++;
        let toRun = program;
        if (toRun?.className === "Cassette") {
            toRun = toRun.files[0]?.file;
        }
        if (toRun === undefined) {
            trs80.reset();
        } else if (toRun.className === "BasicProgram") {
            runBasicProgram(toRun);
        } else {
            trs80.runTrs80File(toRun);
        }
    };

    const controlPanel = new ControlPanel(screen.getNode());
    controlPanel.addResetButton(runProgram);
    controlPanel.addSettingsButton(new SettingsPanel(screen.getNode(), trs80, PanelType.HARDWARE));
    controlPanel.addSettingsButton(new SettingsPanel(screen.getNode(), trs80, PanelType.VIEW));
    controlPanel.addMuteButton(soundPlayer);

    const programPromise = loadProgram();
    programPromise.catch(error => showMessage(String(error.message ?? error)));

    const start = async () => {
        document.getElementById("start")?.remove();
        trs80.reset();
        trs80.start();
        try {
            program = await programPromise;
            runProgram();
        } catch (error) {
            // Already shown; leave the machine at its Basic prompt.
        }
        window.focus();
    };

    const startButton = document.getElementById("start");
    if (params.get("start") === "auto" || startButton === null) {
        start();
    } else {
        startButton.addEventListener("click", start);
    }

    // Let a click anywhere give the emulator the keyboard.
    document.body.addEventListener("click", () => window.focus());
}

main();
