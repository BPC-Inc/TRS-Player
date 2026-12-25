<?php
/**
 * Plugin Name:       TRS-80 Player
 * Plugin URI:        https://80retro.com/trs80-player/
 * Description:       Run TRS-80 programs in an emulator on your site. Adds a "TRS-80 Programs" section with a page and a Play button for each program, plus the [trs80], [trs80_play] and [trs80_programs] shortcodes.
 * Version:           2.0.0
 * Requires at least: 6.0
 * Requires PHP:      7.4
 * Author:            80retro
 * Author URI:        https://80retro.com
 * License:           GPL-2.0-or-later
 * License URI:       https://www.gnu.org/licenses/gpl-2.0.html
 * Text Domain:       trs80-player
 *
 * By Steve Brown of 80retro.com with a solid assist from Claude.
 *
 * @package   TRS80_Player
 * @author    Steve Brown <steve@80retro.com> (https://stevebrown.net/)
 * @copyright 2026 Steve Brown
 * @license   GPL-2.0-or-later
 *
 * TRS-80 Player is free software: you can redistribute it and/or modify it under the terms
 * of the GNU General Public License as published by the Free Software Foundation, either
 * version 2 of the License, or (at your option) any later version.
 *
 * TRS-80 Player is distributed in the hope that it will be useful, but WITHOUT ANY WARRANTY;
 * without even the implied warranty of MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.
 * See the GNU General Public License (the LICENSE file) for more details.
 *
 * The emulator in player/emulator.html is Steve Brown's own, under the MIT license. See
 * player/LICENSE.txt.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

define( 'TRS80_PLAYER_VERSION', '2.0.0' );
define( 'TRS80_PLAYER_POST_TYPE', 'trs80_program' );

require_once __DIR__ . '/includes/emulator.php';

/* ------------------------------------------------------------------------
 * Uploading TRS-80 files to the Media Library.
 * --------------------------------------------------------------------- */

/** TRS-80 file types we let the Media Library accept. */
function trs80_player_mime_types() {
	return array(
		'bas' => 'text/plain',
		'cas' => 'application/octet-stream',
		'cmd' => 'application/octet-stream',
		'dsk' => 'application/octet-stream',
		'jv1' => 'application/octet-stream',
		'jv3' => 'application/octet-stream',
		'dmk' => 'application/octet-stream',
	);
}

add_filter( 'upload_mimes', function ( $mimes ) {
	if ( current_user_can( 'upload_files' ) ) {
		$mimes = array_merge( $mimes, trs80_player_mime_types() );
	}
	return $mimes;
} );

// WordPress also sniffs a file's contents; TRS-80 binaries don't look like anything it
// knows, so accept our extensions by name.
add_filter( 'wp_check_filetype_and_ext', function ( $data, $file, $filename ) {
	$ext   = strtolower( pathinfo( $filename, PATHINFO_EXTENSION ) );
	$types = trs80_player_mime_types();
	if ( isset( $types[ $ext ] ) && current_user_can( 'upload_files' ) ) {
		$data['ext']             = $ext;
		$data['type']            = $types[ $ext ];
		$data['proper_filename'] = false;
	}
	return $data;
}, 10, 3 );

/* ------------------------------------------------------------------------
 * Emulator settings and the player address.
 * --------------------------------------------------------------------- */

/** The settings a program can have, with their defaults. */
function trs80_player_defaults() {
	return array(
		'file'  => '',
		'model' => '1',
		'ram'   => '48',
		'color' => 'white',
		// Behind the text: a color as #rrggbb, or '' for the site's setting.
		'background' => '',
		// On-screen keyboard: auto (on touch screens), show, hide (button to show it), off.
		'keyboard' => 'auto',
	);
}

/** Keep only allowed values, falling back to the defaults. */
function trs80_player_clean( $settings ) {
	$d = trs80_player_defaults();
	$s = wp_parse_args( (array) $settings, $d );
	return array(
		'file'  => '' === trim( (string) $s['file'] ) ? '' : esc_url_raw( trim( (string) $s['file'] ) ),
		'model' => in_array( (string) $s['model'], array( '1', '3', '4' ), true ) ? (string) $s['model'] : $d['model'],
		'ram'   => in_array( (string) $s['ram'], array( '4', '16', '32', '48' ), true ) ? (string) $s['ram'] : $d['ram'],
		'color' => in_array( (string) $s['color'], array( 'white', 'green', 'amber' ), true ) ? (string) $s['color'] : $d['color'],
		'background' => trs80_player_color( $s['background'] ),
		'keyboard' => in_array( (string) $s['keyboard'], array( 'auto', 'show', 'hide', 'off' ), true ) ? (string) $s['keyboard'] : $d['keyboard'],
	);
}

/**
 * Address of the emulator page for these settings.
 *
 * @param array $settings  file, model, ram, color, background, keyboard.
 * @param bool  $autostart start running at once instead of showing "Click to run".
 */
function trs80_player_url( $settings, $autostart ) {
	$s    = trs80_player_clean( $settings );
	$args = trs80_player_site_args() + array(
		'model' => $s['model'],
		'ram'   => $s['ram'],
		'color' => $s['color'],
	);
	$background = '' !== $s['background'] ? $s['background'] : trs80_player_background();
	if ( '' !== $background ) {
		$args['background'] = substr( $background, 1 );
	}
	if ( '' !== $s['file'] ) {
		$args['file'] = $s['file'];
	}
	if ( 'auto' !== $s['keyboard'] ) {
		$args['kbd'] = $s['keyboard'];
	}
	if ( isset( $settings['fullscreen'] ) && in_array( strtolower( (string) $settings['fullscreen'] ), array( 'off', 'no' ), true ) ) {
		$args['fullscreen'] = 'off';
	}
	if ( $autostart ) {
		$args['start'] = 'auto';
	}
	// The plugin version, so browsers load the new player after an update instead of a saved copy.
	$args['v'] = TRS80_PLAYER_VERSION;
	return add_query_arg( array_map( 'rawurlencode', $args ), plugins_url( 'player/emulator.html', __FILE__ ) );
}

/** The emulator embedded in the page. */
function trs80_player_iframe( $settings, $autostart, $width ) {
	$s = trs80_player_clean( $settings );
	trs80_player_enqueue();
	return sprintf(
		'<iframe class="trs80-player trs80-kbd-%s" src="%s" title="%s" style="display:block;width:100%%;max-width:%dpx;aspect-ratio:4/3;border:0;margin:1em 0;" allow="autoplay; fullscreen" allowfullscreen loading="lazy"></iframe>',
		esc_attr( $s['keyboard'] ),
		esc_url( trs80_player_url( $settings, $autostart ) ),
		esc_attr__( 'TRS-80 emulator', 'trs80-player' ),
		max( 200, intval( $width ) )
	);
}

/**
 * A Play button that opens the emulator in a popup.
 *
 * @param array     $settings file, model, ram, color, background.
 * @param string    $label    button text (in icon mode, the tooltip and the name screen readers say).
 * @param string    $title    title shown above the emulator in the popup.
 * @param string    $popup    "modal" (a popup over the page) or "window" (a new browser window).
 * @param bool|null $icon     true for an icon instead of the text; null for the site's setting.
 */
function trs80_player_button( $settings, $label, $title, $popup = 'modal', $icon = null ) {
	trs80_player_enqueue();
	$attrs = sprintf(
		'type="button" data-trs80-src="%s" data-trs80-title="%s" data-trs80-popup="%s"',
		esc_url( trs80_player_url( $settings, true ) ),
		esc_attr( $title ),
		'window' === $popup ? 'window' : 'modal'
	);
	if ( null === $icon ? trs80_player_icons() : $icon ) {
		return sprintf( '<button %1$s class="trs80-play trs80-icon-button" title="%2$s" aria-label="%2$s">%3$s</button>', $attrs, esc_attr( $label ), trs80_player_icon_img( 'play' ) );
	}
	return sprintf( '<button %s class="trs80-play"><span class="trs80-play-icon" aria-hidden="true"></span>%s</button>', $attrs, esc_html( $label ) );
}

/**
 * A Download button: a link to the program's file, a zip on this site or a page such as a
 * GitHub repository.
 *
 * @param string    $url   where it goes.
 * @param string    $label button text (in icon mode, the tooltip and the name screen readers say).
 * @param bool|null $icon  true for an icon instead of the text; null for the site's setting.
 */
function trs80_player_download_button( $url, $label, $icon = null ) {
	trs80_player_enqueue();
	// A file on this site is saved, not opened. (Browsers ignore "download" on other sites' links.)
	$home  = wp_parse_url( home_url(), PHP_URL_HOST );
	$local = wp_parse_url( $url, PHP_URL_HOST ) === $home && preg_match( '/\.[a-z0-9]{2,4}$/i', (string) wp_parse_url( $url, PHP_URL_PATH ) );
	$attrs = 'href="' . esc_url( $url ) . '"' . ( $local ? ' download' : '' );
	if ( null === $icon ? trs80_player_icons() : $icon ) {
		return sprintf( '<a %1$s class="trs80-download trs80-icon-button" title="%2$s" aria-label="%2$s">%3$s</a>', $attrs, esc_attr( $label ), trs80_player_icon_img( 'download' ) );
	}
	return sprintf( '<a %s class="trs80-download"><span class="trs80-download-icon" aria-hidden="true"></span>%s</a>', $attrs, esc_html( $label ) );
}

/** Whether the site's buttons show icons instead of text (Settings → TRS-80 Player). */
function trs80_player_icons() {
	return 'icon' === get_option( 'trs80_player_buttons', 'text' );
}

/**
 * A shortcode's icon="..." option: yes or no, or the site's setting when it's left out.
 *
 * @return bool|null
 */
function trs80_player_icon_option( $value ) {
	$value = strtolower( trim( (string) $value ) );
	if ( in_array( $value, array( 'yes', 'on', 'true', '1', 'icon' ), true ) ) {
		return true;
	}
	if ( in_array( $value, array( 'no', 'off', 'false', '0', 'text' ), true ) ) {
		return false;
	}
	return null;
}

/** The size of icon buttons, in pixels. */
function trs80_player_icon_size() {
	$size = intval( get_option( 'trs80_player_icon_size', 48 ) );
	return $size >= 16 && $size <= 256 ? $size : 48;
}

/** The icon image of a button: the site's own image if one is chosen, or the plugin's. */
function trs80_player_icon_img( $which ) {
	$url = (string) get_option( 'trs80_player_' . $which . '_icon', '' );
	if ( '' === $url ) {
		$url = plugins_url( 'assets/icons/' . $which . '.svg', __FILE__ );
	}
	$size = trs80_player_icon_size();
	return sprintf( '<img src="%s" alt="" width="%2$d" height="%2$d" style="width:%2$dpx;height:%2$dpx">', esc_url( $url ), $size );
}

/** Load the popup script and styles (once, in the footer). */
function trs80_player_enqueue() {
	wp_enqueue_style( 'trs80-player', plugins_url( 'assets/trs80-player.css', __FILE__ ), array(), TRS80_PLAYER_VERSION );
	wp_enqueue_script( 'trs80-player', plugins_url( 'assets/trs80-player.js', __FILE__ ), array(), TRS80_PLAYER_VERSION, true );
	wp_localize_script( 'trs80-player', 'trs80PlayerText', array(
		'close' => __( 'Close', 'trs80-player' ),
		'help'  => __( 'Click the screen, then type. Move the mouse over it for reset, sound and colors.', 'trs80-player' ),
		'helpKbd' => __( 'The buttons at the bottom right are full screen and an on-screen keyboard.', 'trs80-player' ),
		'helpTouch' => __( 'Tap the screen for reset, sound and colors.', 'trs80-player' ),
	) );
}

/* ------------------------------------------------------------------------
 * The "TRS-80 Programs" section: one page per program.
 * --------------------------------------------------------------------- */

function trs80_player_register_post_type() {
	register_post_type( TRS80_PLAYER_POST_TYPE, array(
		'labels'       => array(
			'name'               => __( 'TRS-80 Programs', 'trs80-player' ),
			'singular_name'      => __( 'TRS-80 Program', 'trs80-player' ),
			'add_new'            => __( 'Add New Program', 'trs80-player' ),
			'add_new_item'       => __( 'Add New TRS-80 Program', 'trs80-player' ),
			'edit_item'          => __( 'Edit TRS-80 Program', 'trs80-player' ),
			'new_item'           => __( 'New TRS-80 Program', 'trs80-player' ),
			'view_item'          => __( 'View Program', 'trs80-player' ),
			'search_items'       => __( 'Search Programs', 'trs80-player' ),
			'not_found'          => __( 'No programs found', 'trs80-player' ),
			'not_found_in_trash' => __( 'No programs found in Trash', 'trs80-player' ),
			'all_items'          => __( 'All Programs', 'trs80-player' ),
			'menu_name'          => __( 'TRS-80 Programs', 'trs80-player' ),
		),
		'public'       => true,
		'has_archive'  => true,
		'rewrite'      => array( 'slug' => trs80_player_slug() ),
		'menu_icon'    => 'dashicons-desktop',
		'show_in_rest' => true,
		'supports'     => array( 'title', 'editor', 'author', 'thumbnail', 'excerpt', 'revisions' ),
		'taxonomies'   => array( 'category', 'post_tag' ),
	) );

	foreach ( array( 'file', 'model', 'ram', 'color', 'background', 'keyboard', 'label', 'download', 'download_label', 'shared' ) as $key ) {
		register_post_meta( TRS80_PLAYER_POST_TYPE, '_trs80_' . $key, array(
			'type'          => 'string',
			'single'        => true,
			'show_in_rest'  => false,
			'auth_callback' => function () {
				return current_user_can( 'edit_posts' );
			},
		) );
	}
}
add_action( 'init', 'trs80_player_register_post_type' );

// Make the program pages' addresses work as soon as the plugin is activated.
register_activation_hook( __FILE__, function () {
	trs80_player_register_post_type();
	flush_rewrite_rules();
} );
register_deactivation_hook( __FILE__, 'flush_rewrite_rules' );

/* ------------------------------------------------------------------------
 * Settings → TRS-80 Player: the address of the program pages.
 * --------------------------------------------------------------------- */

define( 'TRS80_PLAYER_DEFAULT_SLUG', 'trs80-programs' );

/** The first part of the program pages' addresses: yoursite.com/<slug>/program-name/. */
function trs80_player_slug() {
	$slug = sanitize_title( (string) get_option( 'trs80_player_slug', TRS80_PLAYER_DEFAULT_SLUG ) );
	return '' === $slug ? TRS80_PLAYER_DEFAULT_SLUG : $slug;
}

/** Check a new slug; keep the old one if it can't be used. */
function trs80_player_sanitize_slug( $value ) {
	$old  = trs80_player_slug();
	$slug = sanitize_title( (string) $value );
	if ( '' === $slug ) {
		return TRS80_PLAYER_DEFAULT_SLUG;
	}
	// Addresses WordPress itself uses.
	$reserved = array( 'wp-admin', 'wp-content', 'wp-includes', 'wp-json', 'feed', 'page', 'category', 'tag', 'author', 'search', 'embed', 'comments', 'attachment', 'type' );
	if ( in_array( $slug, $reserved, true ) ) {
		/* translators: %s: the slug the user typed */
		add_settings_error( 'trs80_player_slug', 'reserved', sprintf( __( '"%s" is used by WordPress itself. Please choose another.', 'trs80-player' ), $slug ) );
		return $old;
	}
	// A page or post already at that address would hide the program list (or the reverse).
	$page = get_page_by_path( $slug, OBJECT, array( 'page', 'post' ) );
	if ( $page && 'trash' !== $page->post_status ) {
		/* translators: 1: the slug, 2: the title of the page using it */
		add_settings_error( 'trs80_player_slug', 'taken', sprintf( __( 'The page "%2$s" already uses the address /%1$s/. Please choose another, or change that page\'s address first.', 'trs80-player' ), $slug, get_the_title( $page ) ) );
		return $old;
	}
	return $slug;
}

add_action( 'admin_init', function () {
	register_setting( 'trs80_player', 'trs80_player_slug', array(
		'type'              => 'string',
		'default'           => TRS80_PLAYER_DEFAULT_SLUG,
		'sanitize_callback' => 'trs80_player_sanitize_slug',
	) );
	register_setting( 'trs80_player', 'trs80_player_buttons', array(
		'type'              => 'string',
		'default'           => 'text',
		'sanitize_callback' => function ( $value ) {
			return 'icon' === $value ? 'icon' : 'text';
		},
	) );
	foreach ( array( 'play', 'download' ) as $which ) {
		register_setting( 'trs80_player', 'trs80_player_' . $which . '_icon', array(
			'type'              => 'string',
			'default'           => '',
			'sanitize_callback' => 'esc_url_raw',
		) );
	}
	register_setting( 'trs80_player', 'trs80_player_icon_size', array(
		'type'              => 'integer',
		'default'           => 48,
		'sanitize_callback' => function ( $value ) {
			$value = intval( $value );
			return $value >= 16 && $value <= 256 ? $value : 48;
		},
	) );
} );

// When the slug changes: rebuild WordPress's address rules (on the next page load, when the
// post type is registered with the new slug), and remember the old slug so its links redirect.
function trs80_player_slug_changed( $old, $new ) {
	$old = sanitize_title( (string) $old );
	$new = sanitize_title( (string) $new );
	if ( $old === $new ) {
		return;
	}
	$previous   = (array) get_option( 'trs80_player_old_slugs', array() );
	$previous[] = '' === $old ? TRS80_PLAYER_DEFAULT_SLUG : $old;
	$previous   = array_values( array_diff( array_unique( $previous ), array( $new ) ) );
	update_option( 'trs80_player_old_slugs', $previous, false );
	delete_option( 'rewrite_rules' );
}
add_action( 'update_option_trs80_player_slug', 'trs80_player_slug_changed', 10, 2 );
// The first time it's saved, the setting is created rather than updated.
add_action( 'add_option_trs80_player_slug', function ( $option, $value ) {
	trs80_player_slug_changed( TRS80_PLAYER_DEFAULT_SLUG, $value );
}, 10, 2 );

// Old links (yoursite.com/old-slug/...) go to the new address. This runs before WordPress's
// own guess at a missing page, which could send them to the program's file instead.
add_action( 'template_redirect', function () {
	// Not when a real page or post now has that address. (WordPress may read an old address
	// as an uploaded file's attachment page, so those are redirected too.)
	if ( ! is_404() && ! is_attachment() ) {
		return;
	}
	$old_slugs = (array) get_option( 'trs80_player_old_slugs', array() );
	if ( ! $old_slugs ) {
		return;
	}
	$home = rtrim( (string) wp_parse_url( home_url( '/' ), PHP_URL_PATH ), '/' );
	$path = (string) wp_parse_url( isset( $_SERVER['REQUEST_URI'] ) ? esc_url_raw( wp_unslash( $_SERVER['REQUEST_URI'] ) ) : '', PHP_URL_PATH );
	if ( '' !== $home && 0 === strpos( $path, $home ) ) {
		$path = substr( $path, strlen( $home ) );
	}
	$path = ltrim( $path, '/' );
	foreach ( $old_slugs as $old ) {
		if ( $path === $old || 0 === strpos( $path, $old . '/' ) ) {
			$rest = substr( $path, strlen( $old ) );
			$query = (string) wp_parse_url( isset( $_SERVER['REQUEST_URI'] ) ? esc_url_raw( wp_unslash( $_SERVER['REQUEST_URI'] ) ) : '', PHP_URL_QUERY );
			wp_safe_redirect( home_url( '/' . trs80_player_slug() . $rest ) . ( '' !== $query ? '?' . $query : '' ), 301 );
			exit;
		}
	}
}, 1 );

add_action( 'admin_menu', function () {
	add_options_page( __( 'TRS-80 Player', 'trs80-player' ), __( 'TRS-80 Player', 'trs80-player' ), 'manage_options', 'trs80-player', 'trs80_player_settings_page' );
} );

// A "Settings" link next to Deactivate on the Plugins screen.
add_filter( 'plugin_action_links_' . plugin_basename( __FILE__ ), function ( $links ) {
	array_unshift( $links, '<a href="' . esc_url( admin_url( 'options-general.php?page=trs80-player' ) ) . '">' . esc_html__( 'Settings', 'trs80-player' ) . '</a>' );
	return $links;
} );

function trs80_player_settings_page() {
	if ( ! current_user_can( 'manage_options' ) ) {
		return;
	}
	$list = get_post_type_archive_link( TRS80_PLAYER_POST_TYPE );
	?>
	<div class="wrap">
		<h1><?php esc_html_e( 'TRS-80 Player', 'trs80-player' ); ?></h1>
		<?php trs80_player_rom_settings(); ?>

		<h2><?php esc_html_e( 'Emulator and program pages', 'trs80-player' ); ?></h2>
		<form method="post" action="options.php">
			<?php settings_fields( 'trs80_player' ); ?>
			<table class="form-table" role="presentation">
				<?php trs80_player_emulator_rows(); ?>
				<tr>
					<th scope="row"><label for="trs80_player_slug"><?php esc_html_e( 'Program pages address', 'trs80-player' ); ?></label></th>
					<td>
						<code><?php echo esc_html( home_url( '/' ) ); ?></code><input name="trs80_player_slug" id="trs80_player_slug" type="text" class="regular-text code" value="<?php echo esc_attr( trs80_player_slug() ); ?>" style="width:16em"><code>/program-name/</code>
						<p class="description">
							<?php esc_html_e( 'The list of all your programs is at this address too. Letters, numbers and hyphens; for example "programs" or "trs-80".', 'trs80-player' ); ?>
							<?php esc_html_e( 'Links to the old address keep working: they take visitors to the new one.', 'trs80-player' ); ?>
						</p>
						<?php if ( '' === get_option( 'permalink_structure' ) ) : ?>
							<p class="description"><?php esc_html_e( 'Your site uses plain permalinks (Settings → Permalinks), so addresses look like ?trs80_program=name and this setting has no effect until you choose another permalink structure.', 'trs80-player' ); ?></p>
						<?php elseif ( $list ) : ?>
							<p><?php esc_html_e( 'Now:', 'trs80-player' ); ?> <a href="<?php echo esc_url( $list ); ?>"><?php echo esc_html( $list ); ?></a></p>
						<?php endif; ?>
					</td>
				</tr>
				<tr>
					<th scope="row"><?php esc_html_e( 'Play and Download buttons', 'trs80-player' ); ?></th>
					<td>
						<fieldset>
							<label><input type="radio" name="trs80_player_buttons" value="text" <?php checked( ! trs80_player_icons() ); ?>> <?php esc_html_e( 'Text', 'trs80-player' ); ?></label><br>
							<label><input type="radio" name="trs80_player_buttons" value="icon" <?php checked( trs80_player_icons() ); ?>> <?php esc_html_e( 'Icon only (the text shows when the mouse is over it, and screen readers say it)', 'trs80-player' ); ?></label>
						</fieldset>
						<p class="description"><?php esc_html_e( 'A shortcode can choose for itself with icon="yes" or icon="no".', 'trs80-player' ); ?></p>
					</td>
				</tr>
				<?php
				$icons = array(
					'play'     => __( 'Play icon', 'trs80-player' ),
					'download' => __( 'Download icon', 'trs80-player' ),
				);
				foreach ( $icons as $which => $heading ) :
					$name = 'trs80_player_' . $which . '_icon';
					?>
				<tr>
					<th scope="row"><label for="<?php echo esc_attr( $name ); ?>"><?php echo esc_html( $heading ); ?></label></th>
					<td>
						<span class="trs80-icon-preview" style="display:inline-block;vertical-align:middle;margin-right:8px"><?php echo trs80_player_icon_img( $which ); // phpcs:ignore WordPress.Security.EscapeOutput -- escaped in trs80_player_icon_img(). ?></span>
						<input name="<?php echo esc_attr( $name ); ?>" id="<?php echo esc_attr( $name ); ?>" type="url" class="regular-text code" value="<?php echo esc_attr( (string) get_option( $name, '' ) ); ?>" placeholder="<?php esc_attr_e( 'The plugin\'s own icon', 'trs80-player' ); ?>">
						<button type="button" class="button trs80-choose-file" data-target="#<?php echo esc_attr( $name ); ?>" data-type="image"><?php esc_html_e( 'Choose from Media Library', 'trs80-player' ); ?></button>
					</td>
				</tr>
				<?php endforeach; ?>
				<tr>
					<th scope="row"><label for="trs80_player_icon_size"><?php esc_html_e( 'Icon size', 'trs80-player' ); ?></label></th>
					<td>
						<input name="trs80_player_icon_size" id="trs80_player_icon_size" type="number" min="16" max="256" step="1" class="small-text" value="<?php echo esc_attr( (string) trs80_player_icon_size() ); ?>"> <?php esc_html_e( 'pixels', 'trs80-player' ); ?>
						<p class="description"><?php esc_html_e( 'Leave an icon empty for the plugin\'s own. Your own can be any image; a square one looks best.', 'trs80-player' ); ?></p>
					</td>
				</tr>
			</table>
			<?php submit_button(); ?>
		</form>

		<h2><?php esc_html_e( 'Shortcodes', 'trs80-player' ); ?></h2>
		<p><?php esc_html_e( 'Add these to any page or post in a Shortcode block.', 'trs80-player' ); ?></p>
		<?php trs80_player_shortcode_help(); ?>

		<p><?php esc_html_e( 'By Steve Brown of 80retro.com with a solid assist from Claude.', 'trs80-player' ); ?></p>
	</div>
	<?php
}

/** The shortcode reference on the settings page. */
function trs80_player_shortcode_help() {
	$rows = array(
		array(
			'[trs80_play]',
			__( 'The Play button for the program whose page this is. Put it where you want it on the page; the automatic button at the top then goes away.', 'trs80-player' ),
			array(
				'label="Start the game"' => __( 'the button text', 'trs80-player' ),
				'popup="window"'         => __( 'open a separate browser window instead of a popup over the page', 'trs80-player' ),
				'icon="yes"'             => __( 'the Play icon instead of the text (icon="no" for the text), whatever the setting above says', 'trs80-player' ),
			),
		),
		array(
			'[trs80_play id="123"]',
			__( 'The Play button for another program, anywhere on your site (in a blog post, for example). The number is in the address of the program\'s edit screen (post=123).', 'trs80-player' ),
			array(),
		),
		array(
			'[trs80_download]',
			__( 'The Download button for the program whose page this is (when it has a download link). The automatic one at the top then goes away. Add id="123" for another program\'s.', 'trs80-player' ),
			array(
				'label="Get the source"' => __( 'the button text', 'trs80-player' ),
				'icon="yes"'             => __( 'the Download icon instead of the text, or icon="no"', 'trs80-player' ),
			),
		),
		array(
			'[trs80_programs]',
			__( 'A grid of cards for your programs, each with its featured image, excerpt, a Play button, a Download button (if the program has a download link) and a link to its page.', 'trs80-player' ),
			array(
				'category="games"'       => __( 'only programs in this category; list several to show programs in any of them: category="games,puzzles"', 'trs80-player' ),
				'tag="arcade"'           => __( 'only programs with this tag, or any of several: tag="arcade,maze"', 'trs80-player' ),
				''                       => __( 'With both, a program needs one of the categories and one of the tags. Use the names or slugs listed below. A category includes its sub-categories.', 'trs80-player' ),
				'orderby="date"'         => __( 'the order: title (the default), date, modified or menu_order', 'trs80-player' ),
				'order="DESC"'           => __( 'newest or Z first (the default is ASC)', 'trs80-player' ),
				'limit="6"'              => __( 'show at most this many', 'trs80-player' ),
				'button="Run it"'        => __( 'the text of the Play buttons (the default is Play)', 'trs80-player' ),
				'more="Details"'         => __( 'the text of the link to each program\'s page (the default is More about it); more="" leaves the link out', 'trs80-player' ),
				'download="Get it"'      => __( 'the text of the Download buttons, for programs with a download link (the default is each program\'s own Download button text); download="" leaves them out', 'trs80-player' ),
				' '                      => __( 'In button, more and download, {title} is replaced by the program\'s name: button="Play {title}"', 'trs80-player' ),
				'icon="yes"'             => __( 'icons instead of text on the Play and Download buttons, or icon="no"', 'trs80-player' ),
			),
		),
		array(
			'[trs80 file="URL"]',
			__( 'The emulator embedded in the page, running any program file (copy its address from the Media Library).', 'trs80-player' ),
			array(
				'model="3"'           => __( 'the computer: 1 (the default), 3 or 4', 'trs80-player' ),
				'ram="16"'            => __( 'memory in K: 4, 16, 32 or 48 (the default)', 'trs80-player' ),
				'color="green"'       => __( 'the text: white (the default), green or amber', 'trs80-player' ),
				'background="#374441"' => __( 'the color behind the text (the default is the setting above)', 'trs80-player' ),
				'keyboard="show"'     => __( 'the on-screen keyboard: auto (on phones and tablets; the default), show, hide (button only) or off', 'trs80-player' ),
				'fullscreen="off"'    => __( 'leave out the full-screen button', 'trs80-player' ),
				'autostart="yes"'     => __( 'run at once, without the "Click to run" screen', 'trs80-player' ),
				'width="800"'         => __( 'the largest width in pixels (the default is 640)', 'trs80-player' ),
				'popup="yes"'         => __( 'a Play button that opens a popup instead (or popup="window"), with label="...", title="..." and icon="yes|no"', 'trs80-player' ),
			),
		),
	);
	?>
	<table class="widefat striped" style="max-width:1100px">
		<thead><tr><th style="width:16em"><?php esc_html_e( 'Shortcode', 'trs80-player' ); ?></th><th><?php esc_html_e( 'What it does', 'trs80-player' ); ?></th></tr></thead>
		<tbody>
		<?php foreach ( $rows as $row ) : ?>
			<tr>
				<td><code><?php echo esc_html( $row[0] ); ?></code></td>
				<td>
					<?php echo esc_html( $row[1] ); ?>
					<?php if ( $row[2] ) : ?>
						<br><strong><?php esc_html_e( 'Options:', 'trs80-player' ); ?></strong>
						<ul style="margin:.3em 0 0 1.2em;list-style:disc">
							<?php foreach ( $row[2] as $example => $text ) : ?>
								<li><?php if ( '' !== trim( $example ) ) : ?><code><?php echo esc_html( $example ); ?></code> <?php endif; ?><?php echo esc_html( $text ); ?></li>
							<?php endforeach; ?>
						</ul>
					<?php endif; ?>
				</td>
			</tr>
		<?php endforeach; ?>
		</tbody>
	</table>
	<p><?php esc_html_e( 'Example:', 'trs80-player' ); ?> <code>[trs80_programs category="games" orderby="date" order="DESC" limit="6"]</code></p>
	<?php
	foreach ( array( 'category' => __( 'Categories of your programs', 'trs80-player' ), 'post_tag' => __( 'Tags of your programs', 'trs80-player' ) ) as $taxonomy => $heading ) {
		$terms = trs80_player_program_terms( $taxonomy );
		echo '<h3>' . esc_html( $heading ) . '</h3>';
		if ( ! $terms ) {
			echo '<p>' . esc_html__( 'None yet. Add them on a program\'s edit screen.', 'trs80-player' ) . '</p>';
			continue;
		}
		echo '<p>';
		$items = array();
		foreach ( $terms as $item ) {
			$items[] = esc_html( $item['term']->name ) . ' <code>' . esc_html( $item['term']->slug ) . '</code> (' . esc_html( (string) $item['count'] ) . ')';
		}
		echo wp_kses( implode( ' &nbsp;·&nbsp; ', $items ), array( 'code' => array() ) );
		echo '</p>';
	}
}

/**
 * The categories or tags that published programs use, with how many programs each.
 *
 * @param string $taxonomy "category" or "post_tag".
 * @return array[] each with 'term' (WP_Term) and 'count' (int), by name.
 */
function trs80_player_program_terms( $taxonomy ) {
	$ids = get_posts( array(
		'post_type'      => TRS80_PLAYER_POST_TYPE,
		'post_status'    => 'publish',
		'posts_per_page' => -1,
		'fields'         => 'ids',
		'no_found_rows'  => true,
	) );
	if ( ! $ids ) {
		return array();
	}
	$terms = array();
	foreach ( wp_get_object_terms( $ids, $taxonomy, array( 'fields' => 'all_with_object_id' ) ) as $term ) {
		if ( ! isset( $terms[ $term->term_id ] ) ) {
			$terms[ $term->term_id ] = array( 'term' => $term, 'count' => 0 );
		}
		$terms[ $term->term_id ]['count']++;
	}
	$terms = array_values( $terms );
	usort( $terms, function ( $a, $b ) {
		return strcasecmp( $a['term']->name, $b['term']->name );
	} );
	return $terms;
}

/** A program's emulator settings. */
function trs80_player_program_settings( $post_id ) {
	return trs80_player_clean( array(
		'file'  => get_post_meta( $post_id, '_trs80_file', true ),
		'model' => get_post_meta( $post_id, '_trs80_model', true ),
		'ram'   => get_post_meta( $post_id, '_trs80_ram', true ),
		'color' => get_post_meta( $post_id, '_trs80_color', true ),
		'background' => get_post_meta( $post_id, '_trs80_background', true ),
		'keyboard' => get_post_meta( $post_id, '_trs80_keyboard', true ),
	) );
}

/** A program's Play button text. */
function trs80_player_program_label( $post_id ) {
	$label = get_post_meta( $post_id, '_trs80_label', true );
	/* translators: %s: program name */
	return '' !== $label ? $label : sprintf( __( 'Play %s', 'trs80-player' ), get_the_title( $post_id ) );
}

/** The Play button for a program, or '' if it has no file yet. $icon: see trs80_player_button(). */
function trs80_player_program_button( $post_id, $popup = 'modal', $label = '', $icon = null ) {
	$settings = trs80_player_program_settings( $post_id );
	if ( '' === $settings['file'] ) {
		return '';
	}
	if ( '' === $label ) {
		$label = trs80_player_program_label( $post_id );
	}
	return trs80_player_button( $settings, $label, get_the_title( $post_id ), $popup, $icon );
}

/** A program's Download button text. */
function trs80_player_program_download_label( $post_id ) {
	$label = get_post_meta( $post_id, '_trs80_download_label', true );
	return '' !== $label ? $label : __( 'Download', 'trs80-player' );
}

/** The Download button for a program, or '' if it has no download link. $icon: see trs80_player_button(). */
function trs80_player_program_download( $post_id, $label = '', $icon = null ) {
	$url = (string) get_post_meta( $post_id, '_trs80_download', true );
	if ( '' === $url ) {
		return '';
	}
	if ( '' === $label ) {
		$label = trs80_player_program_download_label( $post_id );
	}
	return trs80_player_download_button( $url, $label, $icon );
}

/** A program's buttons side by side ('' if it has neither). */
function trs80_player_button_row( $buttons ) {
	$buttons = array_filter( $buttons, 'strlen' );
	return $buttons ? '<p class="trs80-play-wrap">' . implode( ' ', $buttons ) . '</p>' : '';
}

// The settings box on the program's edit screen.
add_action( 'add_meta_boxes_' . TRS80_PLAYER_POST_TYPE, function () {
	add_meta_box( 'trs80-program', __( 'Emulator', 'trs80-player' ), 'trs80_player_meta_box', TRS80_PLAYER_POST_TYPE, 'side', 'high' );
} );

function trs80_player_meta_box( $post ) {
	$s     = trs80_player_program_settings( $post->ID );
	$label = get_post_meta( $post->ID, '_trs80_label', true );
	$download       = get_post_meta( $post->ID, '_trs80_download', true );
	$download_label = get_post_meta( $post->ID, '_trs80_download_label', true );
	wp_nonce_field( 'trs80_program_save', 'trs80_program_nonce' );

	$select = function ( $name, $value, $options ) {
		$html = '<select name="' . esc_attr( $name ) . '" id="' . esc_attr( $name ) . '" style="width:100%">';
		foreach ( $options as $k => $text ) {
			$html .= '<option value="' . esc_attr( $k ) . '"' . selected( $value, (string) $k, false ) . '>' . esc_html( $text ) . '</option>';
		}
		return $html . '</select>';
	};
	?>
	<p>
		<label for="trs80_file"><strong><?php esc_html_e( 'Program file', 'trs80-player' ); ?></strong></label><br>
		<input type="url" name="trs80_file" id="trs80_file" value="<?php echo esc_attr( $s['file'] ); ?>" style="width:100%" placeholder="https://.../program.bas">
		<button type="button" class="button trs80-choose-file" data-target="#trs80_file" style="margin-top:4px"><?php esc_html_e( 'Choose from Media Library', 'trs80-player' ); ?></button>
		<br><span class="description"><?php esc_html_e( '.bas, .cas, .cmd, .dsk, .jv1, .jv3 or .dmk', 'trs80-player' ); ?></span>
	</p>
	<p>
		<label for="trs80_model"><strong><?php esc_html_e( 'Computer', 'trs80-player' ); ?></strong></label><br>
		<?php echo $select( 'trs80_model', $s['model'], array( '1' => 'Model I', '3' => 'Model III', '4' => 'Model 4' ) ); // phpcs:ignore WordPress.Security.EscapeOutput -- escaped in $select. ?>
	</p>
	<p>
		<label for="trs80_ram"><strong><?php esc_html_e( 'Memory', 'trs80-player' ); ?></strong></label><br>
		<?php echo $select( 'trs80_ram', $s['ram'], array( '48' => '48K', '32' => '32K', '16' => '16K', '4' => '4K' ) ); // phpcs:ignore WordPress.Security.EscapeOutput ?>
	</p>
	<p>
		<label for="trs80_color"><strong><?php esc_html_e( 'Text color', 'trs80-player' ); ?></strong></label><br>
		<?php echo $select( 'trs80_color', $s['color'], array( 'white' => __( 'White', 'trs80-player' ), 'green' => __( 'Green', 'trs80-player' ), 'amber' => __( 'Amber', 'trs80-player' ) ) ); // phpcs:ignore WordPress.Security.EscapeOutput ?>
	</p>
	<fieldset style="margin:1em 0">
		<legend><strong><?php esc_html_e( 'Background color', 'trs80-player' ); ?></strong></legend>
		<?php trs80_player_background_fields( 'trs80_background', $s['background'], __( 'The site\'s (Settings → TRS-80 Player)', 'trs80-player' ) ); ?>
	</fieldset>
	<p>
		<label for="trs80_keyboard"><strong><?php esc_html_e( 'On-screen keyboard', 'trs80-player' ); ?></strong></label><br>
		<?php echo $select( 'trs80_keyboard', $s['keyboard'], array( 'auto' => __( 'On phones and tablets', 'trs80-player' ), 'show' => __( 'Always shown', 'trs80-player' ), 'hide' => __( 'Hidden (button to show it)', 'trs80-player' ), 'off' => __( 'Never', 'trs80-player' ) ) ); // phpcs:ignore WordPress.Security.EscapeOutput ?>
	</p>
	<?php trs80_player_saves_fields( $post->ID, $s['file'] ); ?>
	<p>
		<label for="trs80_label"><strong><?php esc_html_e( 'Button text', 'trs80-player' ); ?></strong></label><br>
		<input type="text" name="trs80_label" id="trs80_label" value="<?php echo esc_attr( $label ); ?>" style="width:100%" placeholder="<?php echo esc_attr( sprintf( /* translators: %s: program name */ __( 'Play %s', 'trs80-player' ), $post->post_title ? $post->post_title : '…' ) ); ?>">
	</p>
	<p>
		<label for="trs80_download"><strong><?php esc_html_e( 'Download link', 'trs80-player' ); ?></strong></label><br>
		<input type="url" name="trs80_download" id="trs80_download" value="<?php echo esc_attr( $download ); ?>" style="width:100%" placeholder="https://github.com/...">
		<button type="button" class="button trs80-choose-file" data-target="#trs80_download" style="margin-top:4px"><?php esc_html_e( 'Choose from Media Library', 'trs80-player' ); ?></button>
		<br><span class="description"><?php esc_html_e( 'A zip file on your site, or a page such as the program\'s repository. Leave it empty for no Download button.', 'trs80-player' ); ?></span>
	</p>
	<p>
		<label for="trs80_download_label"><strong><?php esc_html_e( 'Download button text', 'trs80-player' ); ?></strong></label><br>
		<input type="text" name="trs80_download_label" id="trs80_download_label" value="<?php echo esc_attr( $download_label ); ?>" style="width:100%" placeholder="<?php esc_attr_e( 'Download', 'trs80-player' ); ?>">
	</p>
	<p class="description"><?php esc_html_e( 'The buttons appear at the top of the page. To put them somewhere else, add the shortcodes [trs80_play] and [trs80_download] where you want them. To show icons instead of text, see Settings → TRS-80 Player.', 'trs80-player' ); ?></p>
	<?php
}

add_action( 'save_post_' . TRS80_PLAYER_POST_TYPE, function ( $post_id ) {
	if ( ! isset( $_POST['trs80_program_nonce'] ) || ! wp_verify_nonce( sanitize_text_field( wp_unslash( $_POST['trs80_program_nonce'] ) ), 'trs80_program_save' ) ) {
		return;
	}
	if ( ( defined( 'DOING_AUTOSAVE' ) && DOING_AUTOSAVE ) || ! current_user_can( 'edit_post', $post_id ) ) {
		return;
	}
	$s = trs80_player_clean( array(
		'file'  => isset( $_POST['trs80_file'] ) ? wp_unslash( $_POST['trs80_file'] ) : '', // phpcs:ignore WordPress.Security.ValidatedSanitizedInput -- cleaned by trs80_player_clean().
		'model' => isset( $_POST['trs80_model'] ) ? sanitize_text_field( wp_unslash( $_POST['trs80_model'] ) ) : '',
		'ram'   => isset( $_POST['trs80_ram'] ) ? sanitize_text_field( wp_unslash( $_POST['trs80_ram'] ) ) : '',
		'color' => isset( $_POST['trs80_color'] ) ? sanitize_text_field( wp_unslash( $_POST['trs80_color'] ) ) : '',
		'background' => trs80_player_posted_background( 'trs80_background' ),
		'keyboard' => isset( $_POST['trs80_keyboard'] ) ? sanitize_text_field( wp_unslash( $_POST['trs80_keyboard'] ) ) : '',
	) );
	foreach ( $s as $key => $value ) {
		update_post_meta( $post_id, '_trs80_' . $key, $value );
	}
	trs80_player_save_shared( $post_id );
	update_post_meta( $post_id, '_trs80_label', isset( $_POST['trs80_label'] ) ? sanitize_text_field( wp_unslash( $_POST['trs80_label'] ) ) : '' );
	update_post_meta( $post_id, '_trs80_download', isset( $_POST['trs80_download'] ) ? esc_url_raw( trim( wp_unslash( $_POST['trs80_download'] ) ) ) : '' ); // phpcs:ignore WordPress.Security.ValidatedSanitizedInput -- esc_url_raw().
	update_post_meta( $post_id, '_trs80_download_label', isset( $_POST['trs80_download_label'] ) ? sanitize_text_field( wp_unslash( $_POST['trs80_download_label'] ) ) : '' );
} );

// The Media Library pickers on the program edit screen and the settings page.
add_action( 'admin_enqueue_scripts', function ( $hook ) {
	$screen  = get_current_screen();
	$program = $screen && TRS80_PLAYER_POST_TYPE === $screen->post_type && in_array( $hook, array( 'post.php', 'post-new.php' ), true );
	if ( ! $program && 'settings_page_trs80-player' !== $hook ) {
		return;
	}
	wp_enqueue_media();
	wp_enqueue_script( 'trs80-player-admin', plugins_url( 'assets/trs80-admin.js', __FILE__ ), array( 'jquery' ), TRS80_PLAYER_VERSION, true );
	wp_localize_script( 'trs80-player-admin', 'trs80AdminText', array(
		'title'  => __( 'Choose a file', 'trs80-player' ),
		'image'  => __( 'Choose an icon', 'trs80-player' ),
		'button' => __( 'Use this file', 'trs80-player' ),
	) );
	if ( ! $program ) {
		wp_enqueue_script( 'trs80-player-roms', plugins_url( 'assets/rom-settings.js', __FILE__ ), array(), TRS80_PLAYER_VERSION, true );
	}
} );

// A "File" column in the list of programs.
add_filter( 'manage_' . TRS80_PLAYER_POST_TYPE . '_posts_columns', function ( $columns ) {
	$columns['trs80_file'] = __( 'Program file', 'trs80-player' );
	return $columns;
} );
add_action( 'manage_' . TRS80_PLAYER_POST_TYPE . '_posts_custom_column', function ( $column, $post_id ) {
	if ( 'trs80_file' === $column ) {
		$file = get_post_meta( $post_id, '_trs80_file', true );
		echo $file ? esc_html( wp_basename( $file ) ) : '<em>' . esc_html__( 'none yet', 'trs80-player' ) . '</em>';
	}
}, 10, 2 );

// Put the Play and Download buttons at the top of a program's text, on its page and in lists of
// programs, unless the text places them itself with [trs80_play] and [trs80_download].
add_filter( 'the_content', function ( $content ) {
	if ( TRS80_PLAYER_POST_TYPE !== get_post_type() || ! in_the_loop() || ! is_main_query() ) {
		return $content;
	}
	$text = get_post_field( 'post_content', get_the_ID() );
	return trs80_player_button_row( array(
		has_shortcode( $text, 'trs80_play' ) ? '' : trs80_player_program_button( get_the_ID() ),
		has_shortcode( $text, 'trs80_download' ) ? '' : trs80_player_program_download( get_the_ID() ),
	) ) . $content;
}, 9 );

// On the /trs80-programs/ listing, add the buttons to each program's excerpt.
add_filter( 'the_excerpt', function ( $excerpt ) {
	if ( ! is_post_type_archive( TRS80_PLAYER_POST_TYPE ) || TRS80_PLAYER_POST_TYPE !== get_post_type() ) {
		return $excerpt;
	}
	return $excerpt . trs80_player_button_row( array(
		trs80_player_program_button( get_the_ID() ),
		trs80_player_program_download( get_the_ID() ),
	) );
} );

/* ------------------------------------------------------------------------
 * Shortcodes.
 * --------------------------------------------------------------------- */

/**
 * [trs80 file="URL" model="1" ram="48" color="white" background="" keyboard="auto" autostart="no" width="640" popup="no" label="Play"]
 *
 * Embeds the emulator in the page, or with popup="yes" (or "window") shows a Play button that
 * opens it in a popup.
 */
add_shortcode( 'trs80', function ( $atts ) {
	$atts = shortcode_atts( array_merge( trs80_player_defaults(), array(
		'autostart' => 'no',
		'width'     => '640',
		'fullscreen' => 'on',
		'popup'     => 'no',
		'label'     => __( 'Play', 'trs80-player' ),
		'title'     => '',
		'icon'      => '',
	) ), $atts, 'trs80' );

	$popup = strtolower( $atts['popup'] );
	if ( in_array( $popup, array( 'yes', 'modal', 'window' ), true ) ) {
		$title = '' !== $atts['title'] ? $atts['title'] : wp_basename( (string) $atts['file'] );
		return '<p class="trs80-play-wrap">' . trs80_player_button( $atts, $atts['label'], $title, 'window' === $popup ? 'window' : 'modal', trs80_player_icon_option( $atts['icon'] ) ) . '</p>';
	}
	return trs80_player_iframe( $atts, 'yes' === strtolower( $atts['autostart'] ), $atts['width'] );
} );

/**
 * [trs80_play]                 the Play button for the program whose page this is.
 * [trs80_play id="123"]        the Play button for another program.
 * Options: label="..." popup="window" icon="yes|no".
 */
add_shortcode( 'trs80_play', function ( $atts ) {
	$atts = shortcode_atts( array(
		'id'    => 0,
		'label' => '',
		'popup' => 'modal',
		'icon'  => '',
	), $atts, 'trs80_play' );

	$post_id = trs80_player_shortcode_program( $atts['id'] );
	if ( ! $post_id ) {
		return '';
	}
	return trs80_player_button_row( array( trs80_player_program_button( $post_id, 'window' === $atts['popup'] ? 'window' : 'modal', $atts['label'], trs80_player_icon_option( $atts['icon'] ) ) ) );
} );

/**
 * [trs80_download]             the Download button for the program whose page this is.
 * [trs80_download id="123"]    the Download button for another program.
 * Options: label="..." icon="yes|no".
 */
add_shortcode( 'trs80_download', function ( $atts ) {
	$atts = shortcode_atts( array(
		'id'    => 0,
		'label' => '',
		'icon'  => '',
	), $atts, 'trs80_download' );

	$post_id = trs80_player_shortcode_program( $atts['id'] );
	if ( ! $post_id ) {
		return '';
	}
	return trs80_player_button_row( array( trs80_player_program_download( $post_id, $atts['label'], trs80_player_icon_option( $atts['icon'] ) ) ) );
} );

/** The program a shortcode is about (its id option, or the page it's on), or 0 if it can't be shown. */
function trs80_player_shortcode_program( $id ) {
	$post_id = intval( $id ) ? intval( $id ) : get_the_ID();
	if ( ! $post_id || TRS80_PLAYER_POST_TYPE !== get_post_type( $post_id ) || 'publish' !== get_post_status( $post_id ) && ! current_user_can( 'edit_post', $post_id ) ) {
		return 0;
	}
	return $post_id;
}

/**
 * The terms named in a shortcode option: a comma-separated list of slugs, names or IDs.
 *
 * @param string $list     what the shortcode was given.
 * @param string $taxonomy "category" or "post_tag".
 * @return int[]|null the term IDs, or null if the option was empty.
 */
function trs80_player_terms( $list, $taxonomy ) {
	$names = array_filter( array_map( 'trim', explode( ',', (string) $list ) ), 'strlen' );
	if ( ! $names ) {
		return null;
	}
	$ids = array();
	foreach ( $names as $name ) {
		$term = get_term_by( 'slug', sanitize_title( $name ), $taxonomy );
		if ( ! $term ) {
			$term = get_term_by( 'name', $name, $taxonomy );
		}
		if ( ! $term && ctype_digit( $name ) ) {
			$term = get_term_by( 'id', intval( $name ), $taxonomy );
		}
		if ( $term ) {
			$ids[] = (int) $term->term_id;
		}
	}
	return $ids;
}

/**
 * [trs80_programs]  cards for published programs, each with a link to its page and a Play button.
 * Options: orderby="title" (or "date", "menu_order"), order="ASC", limit="-1",
 * category="games,utilities" and tag="arcade" (slugs, names or IDs; a program in any of the
 * categories listed, and with any of the tags listed, is shown), button="Play" and
 * more="More about it" (the texts of the Play button and the link to the program's page;
 * {title} in them is the program's name; more="" leaves the link out), download="Download"
 * (the text of the Download buttons, shown for programs that have a download link;
 * download="" leaves them out) and icon="yes|no".
 */
add_shortcode( 'trs80_programs', function ( $atts ) {
	$atts = shortcode_atts( array(
		'orderby'  => 'title',
		'order'    => 'ASC',
		'limit'    => -1,
		'category' => '',
		'tag'      => '',
		'button'   => __( 'Play', 'trs80-player' ),
		'more'     => __( 'More about it', 'trs80-player' ),
		'download' => null,
		'icon'     => '',
	), $atts, 'trs80_programs' );
	$icon = trs80_player_icon_option( $atts['icon'] );

	$args = array(
		'post_type'      => TRS80_PLAYER_POST_TYPE,
		'post_status'    => 'publish',
		'posts_per_page' => intval( $atts['limit'] ),
		'orderby'        => in_array( $atts['orderby'], array( 'title', 'date', 'menu_order', 'modified' ), true ) ? $atts['orderby'] : 'title',
		'order'          => 'DESC' === strtoupper( $atts['order'] ) ? 'DESC' : 'ASC',
		'no_found_rows'  => true,
	);
	$tax_query = array( 'relation' => 'AND' );
	foreach ( array( 'category' => 'category', 'tag' => 'post_tag' ) as $option => $taxonomy ) {
		$ids = trs80_player_terms( $atts[ $option ], $taxonomy );
		if ( null === $ids ) {
			continue;
		}
		// Names that match nothing give an empty list rather than every program.
		$tax_query[] = array(
			'taxonomy'         => $taxonomy,
			'field'            => 'term_id',
			'terms'            => $ids ? $ids : array( 0 ),
			'include_children' => true,
		);
	}
	if ( count( $tax_query ) > 1 ) {
		$args['tax_query'] = $tax_query; // phpcs:ignore WordPress.DB.SlowDBQuery.slow_db_query_tax_query
	}
	$query = new WP_Query( $args );

	trs80_player_enqueue();
	$html = '<div class="trs80-programs">';
	foreach ( $query->posts as $post ) {
		$link  = get_permalink( $post );
		$html .= '<div class="trs80-program-card">';
		if ( has_post_thumbnail( $post ) ) {
			$html .= '<a class="trs80-program-thumb" href="' . esc_url( $link ) . '">' . get_the_post_thumbnail( $post, 'medium' ) . '</a>';
		}
		$html .= '<h3 class="trs80-program-title"><a href="' . esc_url( $link ) . '">' . esc_html( get_the_title( $post ) ) . '</a></h3>';
		$html .= '<p class="trs80-program-excerpt">' . esc_html( get_the_excerpt( $post ) ) . '</p>';
		$title  = get_the_title( $post );
		$button = str_replace( '{title}', $title, trim( (string) $atts['button'] ) );
		$more   = str_replace( '{title}', $title, trim( (string) $atts['more'] ) );
		$html  .= '<p class="trs80-program-actions">' . trs80_player_program_button( $post->ID, 'modal', '' !== $button ? $button : __( 'Play', 'trs80-player' ), $icon );
		// Without download="...", each program's own Download button text.
		if ( null === $atts['download'] ) {
			$download = trs80_player_program_download( $post->ID, '', $icon );
		} elseif ( '' !== trim( (string) $atts['download'] ) ) {
			$download = trs80_player_program_download( $post->ID, str_replace( '{title}', $title, trim( (string) $atts['download'] ) ), $icon );
		} else {
			$download = '';
		}
		if ( '' !== $download ) {
			$html .= ' ' . $download;
		}
		if ( '' !== $more ) {
			$html .= ' <a class="trs80-more" href="' . esc_url( $link ) . '">' . esc_html( $more ) . '</a>';
		}
		$html .= '</p>';
		$html .= '</div>';
	}
	if ( ! $query->posts ) {
		$html .= '<p>' . ( isset( $args['tax_query'] ) ? esc_html__( 'No programs match.', 'trs80-player' ) : esc_html__( 'No programs yet.', 'trs80-player' ) ) . '</p>';
	}
	return $html . '</div>';
} );
