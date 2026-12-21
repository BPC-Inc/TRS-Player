=== TRS-80 Player ===
Contributors: 80retro
Tags: trs-80, emulator, retro computing, vintage computer, basic
Requires at least: 6.0
Tested up to: 6.9
Requires PHP: 7.4
Stable tag: 1.6.2
License: GPL-2.0-or-later
License URI: https://www.gnu.org/licenses/gpl-2.0.html

Let visitors run TRS-80 programs on your site: a page and Play button for each program, with an on-screen keyboard for phones and tablets.

== Description ==

TRS-80 Player runs Radio Shack TRS-80 programs in an emulator, right on your site. Upload a BASIC listing, a cassette image or a disk image, write a page about it, and visitors click **Play** to run it, on a computer, tablet or phone.

* **A page for every program.** Adds a "TRS-80 Programs" section to the dashboard. Each program gets its own page for your write-up, screenshots and instructions, with a Play button at the top.
* **Plays in a popup.** The emulator opens over the page and starts the program at once: no typing RUN. It can also open in a separate window or be embedded in the page.
* **Download buttons.** Give a program a download link, a zip file on your site or its repository, and a Download button appears beside Play.
* **Icon buttons.** Show Play and Download as icons instead of text, with the plugin's icons or your own.
* **Full screen,** with one button.
* **On-screen keyboard** for phones and tablets, laid out like the Model I, with SHIFT, BREAK, CLEAR, ENTER and arrow keys. Keys can be held down for games, and quick taps aren't lost while a program is busy.
* **Model I, III and 4,** 4K to 48K of memory, white, green or amber screen, chosen per program.
* **Program lists.** All your programs at yoursite.com/trs80-programs/ (the address can be changed), or a grid of cards anywhere with `[trs80_programs]`, for all programs or just some categories and tags.
* **Shortcodes** to put a Play button or the emulator in any post. They're all explained on the plugin's settings page.

Supported files: BASIC programs (`.bas`, plain text or tokenized), cassette images (`.cas`), machine-language programs (`.cmd`) and disk images (`.dsk`, `.jv1`, `.jv3`, `.dmk`). BASIC programs run under Level II BASIC.

= Shortcodes =

* `[trs80_play]`: the Play button for the program whose page this is. `[trs80_play id="123"]` for another program. Options: `label="..."`, `popup="window"`, `icon="yes"` (or `no`).
* `[trs80_download]`: the Download button for the program whose page this is; `[trs80_download id="123"]` for another program. Options: `label="..."`, `icon="yes"` (or `no`).
* `[trs80_programs]`: cards for your programs. Options: `category="games"` and `tag="arcade"` (names or slugs; list several, separated by commas, to show programs in any of them; with both, a program needs one of each; a category includes its sub-categories), `orderby="date"` (or `title`, `modified`, `menu_order`), `order="DESC"`, `limit="6"`, `button="Run it"` and `more="Details"` (the texts of the Play buttons and the links to the programs' pages; `{title}` in them is the program's name; `more=""` leaves the link out), `download="Get it"` (the Download buttons' text; `download=""` leaves them out) and `icon="yes"` (or `no`).
* `[trs80 file="URL"]`: the emulator embedded in the page, for any file. Options: `model` (1, 3, 4), `ram` (4, 16, 32, 48), `color` (white, green, amber), `keyboard` (auto, show, hide, off), `fullscreen="off"`, `autostart="yes"`, `width`, and `popup="yes"` (or `window`) with `label` and `title` for a Play button instead.

= Credits =

The emulator is the TRS-80 emulator by Lawrence Kesteloot (https://github.com/lkesteloot/trs80, MIT license), which uses Strongly Typed Events by Kees C. Bakker (MIT license). See `player/THIRD-PARTY-LICENSES.txt`.

= Source code =

`player/trs80-player.js` is a compressed build. Its source is in the plugin's `source` folder (`player.ts`, `keyboard.ts`); the emulator's source is at https://github.com/lkesteloot/trs80. To rebuild it, in the `source` folder run `npm install` and then `npm run build`.

= Privacy =

The plugin doesn't contact any outside service and doesn't collect or store anything about visitors. Programs are loaded from your own site.

== Installation ==

1. In the dashboard go to **Plugins → Add New Plugin**, search for "TRS-80 Player" and click **Install Now**, then **Activate**. (Or upload the plugin's zip file with **Upload Plugin**.)
2. Go to **TRS-80 Programs → Add New Program**.
3. Give it a title and write about the program. Add a featured image and an excerpt for the program list.
4. In the **Emulator** box, click **Choose from Media Library** and upload or pick the program file. Change the computer, memory, screen colour or keyboard if needed.
5. Optionally, give it a **Download link** (a zip file from the Media Library, or the address of its repository) and the Download button's text.
6. Publish. The page has a Play button (and a Download button) at the top.

== Frequently Asked Questions ==

= My BASIC program stops with an L3 error =

L3 means the program uses a Disk BASIC feature (such as DEF FN, INSTR, OPEN or RUN "FILE"). Programs run under Level II BASIC, so those lines need rewriting in Level II.

= Can I run Level I BASIC programs? =

Not as BASIC listings: they're loaded into Level II BASIC.

= How do I put the Play button somewhere else on the page? =

Add a Shortcode block with `[trs80_play]` where you want it. The automatic button at the top then goes away.

= Can the buttons be icons? =

Yes. In **Settings → TRS-80 Player**, choose **Icon only**. The plugin has its own Play and Download icons; you can choose your own images from the Media Library and set their size. The button text still shows when the mouse is over an icon, and screen readers read it. Shortcodes can choose for themselves with `icon="yes"` or `icon="no"`.

= How do I show only some programs? =

Use `[trs80_programs category="games"]` or `[trs80_programs tag="arcade"]`. Settings → TRS-80 Player lists all the shortcodes and your programs' categories and tags.

= How do I change the address of the program pages? =

Go to **Settings → TRS-80 Player**. Links to the old address keep working and take visitors to the new one.

= How do visitors type on a phone? =

The emulator shows a TRS-80 keyboard on phones and tablets. On a computer it's hidden; the keyboard button at the bottom right of the emulator shows it. You can change this per program in the Emulator box.

= Why doesn't my program file upload? =

The plugin lets the Media Library accept TRS-80 files for users who can upload files. Some hosts block unusual file types; if yours does, ask them to allow the TRS-80 file types.

== Screenshots ==

1. A program page with its Play button.
2. The emulator running a program in a popup.
3. The on-screen keyboard on a phone.
4. The Emulator box on a program's edit screen.
5. A list of programs made with [trs80_programs].
6. Settings → TRS-80 Player.

== Changelog ==

= 1.6.2 =
* Fix: the Download button's text took the site's link color; it now stays white like the Play button.

= 1.6.1 =
* Fix: BASIC programs on the Model III and Model 4 waited at the Cass? question and never ran.

= 1.6 =
* A download link for each program (a zip on your site or a repository), shown as a Download button beside Play.
* `[trs80_download]` shortcode, and `download="..."` for `[trs80_programs]`.
* Play and Download buttons can be icons instead of text, with the plugin's icons or your own: a setting, and `icon="yes|no"` in shortcodes.

= 1.5 =
* `[trs80_programs]` options for the button and link texts: `button="..."`, `more="..."`.

= 1.4 =
* `[trs80_programs]` can show only some categories and tags: `category="..."`, `tag="..."`.
* Settings → TRS-80 Player explains every shortcode and lists your programs' categories and tags.

= 1.3 =
* Full-screen button.
* Settings → TRS-80 Player page to change the address of the program pages; old links redirect.
* License changed to GPL-2.0-or-later, with credits for the bundled emulator.
* Removes its settings when the plugin is deleted.

= 1.2.1 =
* Browsers load the new player after an update instead of a saved copy.

= 1.2 =
* On-screen TRS-80 keyboard for phones and tablets.
* Tap the screen for the reset, settings and sound buttons on touch screens.

= 1.1 =
* A page for each program, with a Play button that opens the emulator in a popup.
* [trs80_play] and [trs80_programs] shortcodes.

= 1.0 =
* First version: the [trs80] shortcode.

== Upgrade Notice ==

= 1.6 =
Download buttons for programs, and icon buttons.

= 1.5 =
Choose the button and link texts in program lists.

= 1.4 =
Program lists by category and tag, and a shortcode guide on the settings page.

= 1.3 =
Adds full screen and a setting for the program pages' address.
