/*
 * TRS-80 Player: opens the emulator in a popup when a Play button is clicked.
 * By Steve Brown of 80retro.com with a solid assist from Claude.
 * Author: Steve Brown <steve@80retro.com> (https://stevebrown.net/)
 * Copyright (C) 2026 Steve Brown. License: GPL-2.0-or-later (see LICENSE).
 */
(function () {
    "use strict";

    var text = window.trs80PlayerText || {close: "Close", help: ""};
    var open = null;   // The popup that's showing, if any.
    var touch = (window.matchMedia && window.matchMedia("(pointer: coarse)").matches) || navigator.maxTouchPoints > 0;

    // Whether the player will show its on-screen keyboard (its "kbd" setting, or a touch screen).
    function showsKeyboard(src) {
        var match = /[?&]kbd=([a-z]+)/.exec(src || "");
        var kbd = match ? match[1] : "auto";
        return kbd === "show" || (kbd === "auto" && touch);
    }

    function closePopup() {
        if (open === null) {
            return;
        }
        // Removing the iframe stops the emulator and its sound.
        open.overlay.remove();
        document.documentElement.classList.remove("trs80-modal-open", "trs80-maximized-open");
        document.removeEventListener("keydown", onKeyDown, true);
        if (open.opener && document.contains(open.opener)) {
            open.opener.focus();
        }
        open = null;
    }

    function onKeyDown(event) {
        // Esc closes the popup when the focus is on the page around the emulator. (Inside the
        // emulator, Esc is the TRS-80's BREAK key, and the page never sees it.)
        if (event.key === "Escape") {
            event.preventDefault();
            closePopup();
        } else if (event.key === "Tab" && open !== null) {
            // Keep the focus inside the popup.
            var items = [open.closeButton, open.iframe];
            var i = items.indexOf(document.activeElement);
            event.preventDefault();
            items[(i + (event.shiftKey ? items.length - 1 : 1)) % items.length].focus();
        }
    }

    function openPopup(button) {
        closePopup();
        var src = button.getAttribute("data-trs80-src");
        var title = button.getAttribute("data-trs80-title") || "TRS-80";

        var overlay = document.createElement("div");
        overlay.className = "trs80-modal";
        overlay.addEventListener("mousedown", function (event) {
            if (event.target === overlay) {
                closePopup();
            }
        });

        var dialog = document.createElement("div");
        dialog.className = "trs80-modal-dialog" + (showsKeyboard(src) ? " trs80-with-kbd" : "");
        dialog.setAttribute("role", "dialog");
        dialog.setAttribute("aria-modal", "true");
        dialog.setAttribute("aria-label", title);

        var header = document.createElement("div");
        header.className = "trs80-modal-header";
        var heading = document.createElement("span");
        heading.className = "trs80-modal-title";
        heading.textContent = title;
        var closeButton = document.createElement("button");
        closeButton.type = "button";
        closeButton.className = "trs80-modal-close";
        closeButton.setAttribute("aria-label", text.close);
        closeButton.innerHTML = "&times;";
        closeButton.addEventListener("click", closePopup);
        header.appendChild(heading);
        header.appendChild(closeButton);

        var iframe = document.createElement("iframe");
        iframe.className = "trs80-modal-screen";
        iframe.title = title;
        iframe.allow = "autoplay; fullscreen";
        iframe.setAttribute("allowfullscreen", "");
        iframe.src = src;
        // Give the emulator the keyboard as soon as it's ready.
        iframe.addEventListener("load", function () {
            iframe.focus();
        });

        var help = document.createElement("div");
        help.className = "trs80-modal-help";
        help.textContent = touch && text.helpTouch ? text.helpTouch
            : text.help + (/[?&]kbd=off/.test(src) || !text.helpKbd ? "" : " " + text.helpKbd);

        dialog.appendChild(header);
        dialog.appendChild(iframe);
        dialog.appendChild(help);
        overlay.appendChild(dialog);
        document.body.appendChild(overlay);
        document.documentElement.classList.add("trs80-modal-open");
        document.addEventListener("keydown", onKeyDown, true);

        open = {overlay: overlay, iframe: iframe, closeButton: closeButton, opener: button};
        iframe.focus();
    }

    function openWindow(button) {
        var width = Math.min(960, screen.availWidth - 40);
        var height = Math.round(width * (showsKeyboard(button.getAttribute("data-trs80-src")) ? 1.1 : 0.75));
        var win = window.open(button.getAttribute("data-trs80-src"), "trs80-player",
            "popup=yes,width=" + width + ",height=" + height);
        if (win) {
            win.focus();
        } else {
            // A popup blocker stopped it: use the popup over the page instead.
            openPopup(button);
        }
    }

    // Where the browser won't let the player go full screen (iPhones), it asks the page to
    // stretch it over the whole window instead.
    window.addEventListener("message", function (event) {
        var data = event.data;
        if (!data || (data.trs80 !== "maximize" && data.trs80 !== "restore")) {
            return;
        }
        var on = data.trs80 === "maximize";
        var frames = document.querySelectorAll("iframe.trs80-modal-screen, iframe.trs80-player");
        for (var i = 0; i < frames.length; i++) {
            if (frames[i].contentWindow === event.source) {
                var target = frames[i].classList.contains("trs80-modal-screen") ? open && open.overlay : frames[i];
                if (target) {
                    target.classList.toggle("trs80-maximized", on);
                    document.documentElement.classList.toggle("trs80-maximized-open", on);
                }
            }
        }
    });

    document.addEventListener("click", function (event) {
        var button = event.target.closest ? event.target.closest(".trs80-play") : null;
        if (button === null) {
            return;
        }
        event.preventDefault();
        if (button.getAttribute("data-trs80-popup") === "window") {
            openWindow(button);
        } else {
            openPopup(button);
        }
    });
})();
