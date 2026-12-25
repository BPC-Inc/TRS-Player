# TRS-80 Player for WordPress

Lets visitors run your TRS-80 programs on your site: each program gets its own page
with a description and a Play button that opens the emulator in a popup.

## Install or update
**Plugins → Add New → Upload Plugin**, choose `trs80-player.zip`, then **Activate**. To update,
upload the new zip the same way and click **Replace current with uploaded**. Don't delete the old
version first: that removes its settings and ROMs. (Your programs would stay.)

The current version's `trs80-player.zip` is in this repository (on GitHub, open it and click
**Download raw file**).

**Updating from 1.6 or earlier:** version 2 has a new emulator, which doesn't come with ROMs. Add them
right after updating (see below), because programs can't run without them.

## Add the ROMs
The emulator needs the ROM of each computer that your programs use, and the plugin doesn't come with
any, because they belong to their makers. These directions are on the settings page too.

**Model III and Model 4** (one file does both)

1. Download [ld4-631.iii](https://www.tim-mann.org/trs80/ld4-631.iii) from [Tim Mann's TRS-80 pages](https://www.tim-mann.org/xtrs.html). It's part of LS-DOS, which he has permission to share, and it does the job of the Model III's ROM.
2. In **Settings → TRS-80 Player**, next to **Add a ROM**, choose the file you downloaded. It's saved right away.
3. **Model III and Model 4** now says **Ready**.

**Model I**

1. Get the Level II BASIC ROM. We don't know of a copy that is clearly free to share, so there's no link here. You can copy it from a Model I of your own, or search the web for "TRS-80 Model I Level II ROM". It's one file of 12K, or two files called ROM A and ROM B.
2. If it came as a .zip file, unzip it.
3. In **Settings → TRS-80 Player**, next to **Add a ROM**, choose the file. If there are two, choose both together.
4. **Model I** now says **Ready**.

No Model I ROM? Many Model I BASIC programs also run on a Model III. Choose **Model III** as the computer in the program's Emulator box and try it.

They are kept in the site's database. Visitors' browsers get them when they play a program.

The same page has the emulator's look, the background of its screen and the speed of its disks.

## Add a program
1. **TRS-80 Programs → Add New Program** (new item in the dashboard menu).
2. Type the title and write about the program in the editor: history, how to play,
   screenshots. Add a **Featured image** and an **Excerpt** for the program list.
3. In the **Emulator** box on the right, click **Choose from Media Library** and upload
   or pick the program file (`.bas`, `.cas`, `.cmd`, `.dsk`, `.jv1`, `.jv3`, `.dmk`).
   Set the computer, memory and colors if they aren't Model I / 48K / white on the site's background.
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

## Programs on disks
A disk file has to start by itself, so it needs a disk system on it, such as LDOS 5 for a Model I or
III, or LS-DOS 6 for a Model 4. What a program saves on its disk is kept in the player's browser. In
the Emulator box you can have everyone share it instead, like the high scores of an arcade machine.
If two people play at once, the last one to save wins.

A `.cmd` program made for a Model 4 system also has to be on such a disk.

### LDOS and LS-DOS
These are disk systems, not ROMs, and the plugin doesn't come with them. BASIC, cassette and most `.cmd` programs don't need one. A disk image does, and usually has one on it already. If you want visitors to use LDOS or LS-DOS itself:

1. Download [LDOS for the Model I](https://www.tim-mann.org/trs80/ld1-531.zip), [LDOS for the Model III](https://www.tim-mann.org/trs80/ld3-531.zip) or [LS-DOS for the Model 4](https://www.tim-mann.org/trs80/ld4-631.zip). Their owners let anyone use them and pass them on.
2. Unzip it. The disk is the `.dsk` file. (For the Model I, use `ld1-531.dsk`.)
3. Add a program under **TRS-80 Programs**. In its **Emulator** box, choose the `.dsk` file and the same computer. That computer's ROM has to be added too.
4. Put the owners' copyright notice on the program's page, since they ask for it to stay with the disk. It's on [Tim Mann's Misosys page](https://www.tim-mann.org/misosys.html).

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
amber), `background` (such as `#374441`), `keyboard` (auto, show, hide, off), `fullscreen="off"`, `autostart="yes"`, `width` (max width in
pixels, default 640). An embedded player is taller on phones and tablets, to fit the keyboard.

## Notes
- BASIC programs can be plain-text listings or tokenized files. They run under Level II
  BASIC; Level I programs are not supported. Disk BASIC features (DEF FN, INSTR, OPEN...)
  give an L3 error.
- The program file must be on your own site (the Media Library is fine).

## Credits and license
By Steve Brown of 80retro.com with a solid assist from Claude.

TRS-80 Player's page is https://80retro.com/trs80-player/. It is free software under the GNU General Public
License, version 2 or later (see `LICENSE`).

The emulator in `player/emulator.html` is Steve Brown's own, under the MIT license (see
`player/LICENSE.txt`). Its source is in the `source` folder, whose
[README](source/README.md) says how it works and how to build it.

