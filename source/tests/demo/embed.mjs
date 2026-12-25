// Writes the assembled test program into a source file: node embed.mjs demo.bin demo-rom.ts
import { readFileSync, writeFileSync } from "node:fs";

const [, , from, to] = process.argv;
const lines = readFileSync(from).toString("base64").match(/.{1,96}/g);
writeFileSync(to, `// Made from tests/demo/demo.asm by "npm run demo". Don't change it by hand.
const ENCODED =
${lines.map(line => `    "${line}"`).join(" +\n")};

/** The test program, which stands in for a Model III ROM. */
export const DEMO_ROM = Uint8Array.from(atob(ENCODED), character => character.charCodeAt(0));
`);
