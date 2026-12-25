// Puts the built emulator where the plugin expects it: the page in player/, and the script of the
// settings page in assets/.
// By Steve Brown of 80retro.com with a solid assist from Claude.
// Copyright (C) 2026 Steve Brown. MIT License.
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";

const script = readFileSync("build/player.js", "utf8").replace(/<\/script/gi, "<\\/script");
const page = readFileSync("src/player.html", "utf8").replace("/* player.js goes here */", () => script);
if (!page.includes(script)) throw new Error("src/player.html has no place for the script");
mkdirSync("../player", { recursive: true });
writeFileSync("../player/emulator.html", page);
copyFileSync("LICENSE", "../player/LICENSE.txt");
copyFileSync("build/rom-settings.js", "../assets/rom-settings.js");
