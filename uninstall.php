<?php
/**
 * Removes TRS-80 Player's settings when the plugin is deleted. Your program pages and the
 * files in the Media Library are kept.
 *
 * @package TRS80_Player
 * @author  Steve Brown <steve@80retro.com> (https://stevebrown.net/)
 * @license GPL-2.0-or-later
 */

if ( ! defined( 'WP_UNINSTALL_PLUGIN' ) ) {
	exit;
}

delete_option( 'trs80_player_slug' );
delete_option( 'trs80_player_old_slugs' );
delete_option( 'trs80_player_buttons' );
delete_option( 'trs80_player_play_icon' );
delete_option( 'trs80_player_download_icon' );
delete_option( 'trs80_player_icon_size' );
