# TRS-80 Player for WordPress

Lets visitors run your TRS-80 programs on your site: each program gets its own page
with a description and a Play button that opens the emulator in a popup.

## Install or update
**Plugins → Add New → Upload Plugin**, choose `trs80-player.zip`, then **Activate**.
The current version's `trs80-player.zip` is in this repository (on GitHub, open it and click
**Download raw file**).
(To update, deactivate and delete the old version first. Your programs and settings stay.)

### Installing from GitHub
This repository holds the plugin ready to run, including the built emulator page
(`player/trs80-player.js`), so GitHub's **Code → Download ZIP** can be uploaded as it is.
WordPress then puts it in a folder named after the zip (for example `trs-player-main`)
rather than `trs80-player`. That works, but WordPress sees it as a different plugin from one
installed from `trs80-player.zip`, so deactivate and delete the other copy first. To make a
zip with the usual folder name, run this from the repository's parent folder:

```sh
git -C trs-player archive --format=zip --prefix=trs80-player/ -o trs80-player.zip HEAD
```

The `source` folder goes into the zip too; WordPress ignores it.

## Add a program
1. **TRS-80 Programs → Add New Program** (new item in the dashboard menu).
2. Type the title and write about the program in the editor: history, how to play,
   screenshots. Add a **Featured image** and an **Excerpt** for the program list.
3. In the **Emulator** box on the right, click **Choose from Media Library** and upload
   or pick the program file (`.bas`, `.cas`, `.cmd`, `.dsk`, `.jv1`, `.jv3`, `.dmk`).
   Set the computer, memory and screen colour if they aren't Model I / 48K / white.
4. Optionally, fill in **Download link**: a zip file (click its **Choose from Media
   Library** to upload one) or a web address such as the program's GitHub repository.
   **Download button text** is "Download" if you leave it empty.
5. **Publish.**

The page gets a **Play** button at the top. Clicking it opens the emulator in a popup over
the page and starts the program right away. Close it with the × button, by clicking
outside it, or with Esc. (Inside the emulator, Esc is the TRS-80's BREAK key.)

To put the button somewhere else on the page, add a **Shortcode** block with
`[trs80_play]` where you want it; the automatic one at the top then goes away.
Change its text with `[trs80_play label="Start the crawl"]`, or in the Emulator box.
A program with a download link also gets a **Download** button beside Play; place it
yourself with `[trs80_download]` (and `label="..."`).

## Icon buttons
In **Settings → TRS-80 Player**, set **Play and Download buttons** to **Icon only** to show
a green play icon and a cloud download icon instead of the text. The text still shows as a
tooltip when the mouse is over the icon, and screen readers read it. On the same page you
can choose your own icon images from the Media Library (leave a field empty for the
plugin's icon) and the icon size (48 pixels by default). Any shortcode that shows buttons
can override the setting with `icon="yes"` or `icon="no"`.

## Full screen
The button with four corners, at the bottom right of the emulator next to the keyboard
button, makes the emulator fill the whole screen; press it again (or Esc) to go back.
It works in the popup, a separate window and an embedded player. iPhones don't let web
pages go full screen, so there it stretches the emulator over the whole browser window.
Add `fullscreen="off"` to `[trs80]` to leave the button out.

## On-screen keyboard (phones and tablets)
On a phone or tablet the emulator shows a TRS-80 keyboard under the screen, and the popup
grows to make room for it. On a computer it's hidden; the small keyboard button at the
bottom right of the emulator shows or hides it.

- **SHIFT** applies to the next key; tap it twice to lock it (tap again to unlock).
  The small symbols on the keys are their shifted characters.
- **BREAK**, **CLEAR**, **ENTER** and the four arrows are the TRS-80 keys of those names.
- Keys stay down while your finger is on them, so holding an arrow works in games.
- Quick taps aren't lost when a program is busy: each key waits until the program has
  taken the one before it. You can type ahead while a program is thinking.
- Tap the screen to show the reset, settings and sound buttons.

Per program, the Emulator box has an **On-screen keyboard** setting: *On phones and
tablets* (the default), *Always shown*, *Hidden* (only the button), or *Never*.

## Lists of programs
- Your programs are listed automatically at **yoursite.com/trs80-programs/**. To use a
  different address, go to **Settings → TRS-80 Player** and change `trs80-programs`
  (for example to `programs`). Each program's page moves too, to yoursite.com/programs/name/.
  Links to the old address keep working: they take visitors to the new one.
- Or make your own page and add `[trs80_programs]`: it shows a card for each program with
  its featured image, excerpt, a Play button, a Download button (if it has a download
  link) and a link to its page.
  Options: `category="games"` and `tag="arcade"` (names or slugs; several, separated by
  commas, show programs in any of them; with both, a program needs one of each; a category
  includes its sub-categories), `orderby="date"` (or `title`, `menu_order`), `order="DESC"`, `limit="6"`,
  `button="Run it"` and `more="Details"` (button and link texts; `{title}` is the program's
  name; `more=""` leaves the link out), `download="Get it"` (Download button text;
  `download=""` leaves those buttons out) and `icon="yes"`/`icon="no"`.
- **Settings → TRS-80 Player** explains all the shortcodes and lists your programs'
  categories and tags.
- Programs can be put in **Categories** and **Tags** like posts (for example "Games").

## Shortcodes
| Shortcode | What it shows |
|-----------|---------------|
| `[trs80_play]` | The Play button for the program whose page this is |
| `[trs80_play id="123"]` | The Play button for another program (anywhere, e.g. a blog post) |
| `[trs80_download]` | The Download button for the program whose page this is (`id="123"` for another) |
| `[trs80_programs]` | Cards for all your programs |
| `[trs80 file="URL"]` | The emulator embedded in the page (as before) |
| `[trs80 file="URL" popup="yes" label="Play"]` | A Play button for any file, without a program page |

Add `popup="window"` to `[trs80_play]` or `[trs80]` to open a separate browser window
instead of a popup over the page (if the browser blocks it, the popup is used).

`[trs80]` options: `model` (1, 3, 4), `ram` (4, 16, 32, 48), `color` (white, green,
amber), `keyboard` (auto, show, hide, off), `fullscreen="off"`, `autostart="yes"`, `width` (max width in
pixels, default 640). An embedded player is taller on phones and tablets, to fit the keyboard.

## Notes
- BASIC programs can be plain-text listings or tokenized files. They run under Level II
  BASIC; Level I programs are not supported. Disk BASIC features (DEF FN, INSTR, OPEN...)
  give an L3 error.
- The program file must be on your own site (the Media Library is fine).

## Credits and license
TRS-80 Player is by Steve Brown <steve@80retro.com> (https://80retro.com/),
https://80retro.com/trs80-player/. It is free software under the GNU General Public
License, version 2 or later (see `LICENSE`).

The emulator is Lawrence Kesteloot's TRS-80 emulator (https://github.com/lkesteloot/trs80,
MIT license), version 2.3.1 from npm, which uses Strongly Typed Events by Kees C. Bakker
(MIT license). Their notices are in `player/THIRD-PARTY-LICENSES.txt`.

The emulator package also contains images of the TRS-80 Model I, Model III and Model 4 ROMs,
which are bundled in `player/trs80-player.js`. They were written by Tandy/Radio Shack and
Microsoft and are not covered by the MIT license or the GPL; see
`player/THIRD-PARTY-LICENSES.txt`.

## Rebuilding the emulator page
`player/trs80-player.js` is built from `source/player.ts` (the glue code) and
`source/keyboard.ts` (the on-screen keyboard). In the `source` folder run `npm install`,
then `npm run build`, which writes `../player/trs80-player.js`.
`source/package-lock.json` pins every package, so the build gives the same file each time
(checked with Node 22 and npm 10: the result matched the 1.6 release byte for byte).
`npm run check` only type-checks. `node_modules` is not kept in the repository.
When you change it, raise the version in `trs80-player.php` and in the `?v=` of the script
address in `player/player.html`, so visitors' browsers load the new copy.
