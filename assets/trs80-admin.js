/*
 * TRS-80 Player: the "Choose from Media Library" buttons on a program's edit screen and on the
 * settings page. Each button fills the field its data-target names; data-type="image" shows
 * only images.
 * Author: Steve Brown <steve@80retro.com> (https://stevebrown.net/)
 * Copyright (C) 2026 Steve Brown. License: GPL-2.0-or-later (see LICENSE).
 */
jQuery(function ($) {
    "use strict";
    var text = window.trs80AdminText || {title: "Choose a file", image: "Choose an icon", button: "Use this file"};
    var frames = {};

    $(document).on("click", ".trs80-choose-file", function (event) {
        event.preventDefault();
        var target = $(this).data("target") || "#trs80_file";
        var type = $(this).data("type") || "";
        if (!frames[target]) {
            var options = {title: type === "image" ? text.image : text.title, button: {text: text.button}, multiple: false};
            if (type) {
                options.library = {type: type};
            }
            frames[target] = wp.media(options);
            frames[target].on("select", function () {
                var file = frames[target].state().get("selection").first().toJSON();
                $(target).val(file.url).trigger("change");
            });
        }
        frames[target].open();
    });

    // On the settings page, show a chosen icon at once.
    $(document).on("change input", "#trs80_player_play_icon, #trs80_player_download_icon", function () {
        var img = $(this).siblings(".trs80-icon-preview").find("img");
        var url = $.trim($(this).val());
        if (!img.data("original")) {
            img.data("original", img.attr("src"));
        }
        img.attr("src", url || img.data("original"));
    });
});
