# The TRS-80 Player emulator

A TRS-80 Model I, III and 4 emulator that runs in a web page, written in TypeScript for the TRS-80
Player plugin. It has no dependencies when it runs.

By Steve Brown of 80retro.com with a solid assist from Claude.

## Build it
```sh
npm install
npm run build
```
This writes `../player/emulator.html`, the page that a Play button opens, and
`../assets/rom-settings.js`, which reads the ROM files on the plugin's settings page. Both are kept in
the repository, so the plugin runs without building anything.

After a change, raise the version in `../trs80-player.php`.

## What works
- The Z80 processor, including its undocumented instructions and flags, with exact timing.
- A Model I or Model III with 4K to 48K: the screen in 64 and 32 columns, keyboard, timer and sound.
- A Model 4 with 128K: its four arrangements of memory, 80 by 24 characters, inverse video, both
  speeds, its sound port, and the CTRL, CAPS and F1 to F3 keys. It uses the Model III's ROM.
- BASIC programs (plain listings or tokenized), `/CMD` files and `.cas` cassette images, started
  automatically. A `/CMD` file that looks for files on a disk is told there are none.
- Disk drives, for DMK, JV1 and JV3 files. The Model I has an FD1771 controller (single density)
  and the Model III an FD1793 (both densities). Programs can write and format disks.
- An on-screen keyboard. Taps made while a BASIC program is busy wait until it asks for a key.

LDOS 5.3.1 has been tried on the Model I and III, and LS-DOS 6.3.1 on the Model 4.

## What's missing
Cassette input and output from programs, the special characters of the Model III and 4 (codes C0 to
FF, and below 20), the wait states of their screens, and the Model 4's high-resolution board. An
original Model III ROM hasn't been tried, only the MODELA/III file that stands in for one.

## Where things are
| File in `src/` | What it does |
|------|------------|
| `z80.ts` | The processor |
| `machine.ts`, `model-4-memory.ts` | The computers: memory, ports, timer and interrupts |
| `display.ts`, `font.ts` | The screen and its characters |
| `keyboard.ts`, `host-keyboard.ts`, `touch-keyboard.ts`, `taps.ts` | The TRS-80's keyboard, yours, and the one on the screen |
| `sound.ts`, `speaker.ts` | Sound |
| `disk.ts`, `disk-controller.ts` | Disk files and the disk controllers |
| `program.ts`, `launcher.ts` | Reading program files and starting them |
| `pace.ts` | Keeps time, and hurries while a disk is in use |
| `saves.ts`, `disk-store.ts` | What programs write on disks, kept in the browser or on the site |
| `rom.ts`, `rom-settings.ts` | ROM files |
| `player.ts`, `player.html` | The page |

The plugin gives the page its settings in the address; the top of `player.ts` lists them.

## How it was written
It is original code, written for this project by Claude, Anthropic's AI model, working for Steve
Brown. No source code of another emulator was used.

- **Processor:** Zilog's Z80 CPU User Manual (UM0080) and Sean Young's "The Undocumented Z80
  Documented" describe the behavior it follows. It is checked with the published tests below.
- **Computers:** Radio Shack's Model III service manual, its Model 4 Technical Reference Manual (1985),
  and the memory, port and BASIC token lists at trs-80.com and fileformats.archiveteam.org.
- **Disks:** Western Digital's FD1771 and FD179x descriptions, the port list at trs-80.com, and Tim
  Mann's description of the JV3 format.
- **Characters:** drawn for this project, not copied from Radio Shack's character generator chip.

## Tests
`npm test` checks types and runs the tests. The processor's tests need files that have their own
licenses, so they aren't kept here and are skipped without them. Put them in `fixtures/`:

| File | What it is | SHA-256 starts |
|------|------------|----------------|
| `tests.in` | FUSE project's opcode tests | `fec4e44dfa4f` |
| `tests.expected` | Their expected results | `207dc604db5d` |
| `zexdoc.com` | Frank Cringle's exerciser, documented flags | `998300877034` |
| `zexall.com` | The same with all flags | `07f72770b732` |

They are in `tests/fuse` and `tests/roms` in https://github.com/floooh/chips-test. The two
exercisers take a few minutes, so they run only with `ZEX=1 npm test`.

No Radio Shack ROM is needed: the tests start a small program of our own, `tests/demo/demo.asm`, in
place of one. `npm run demo` assembles it again with `z80asm` (the Debian and Ubuntu package).

## License
Copyright (C) 2026 Steve Brown. MIT License; see `LICENSE`. The plugin around the emulator is
GPL-2.0-or-later.
