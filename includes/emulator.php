<?php
/**
 * What the emulator needs from the site: ROMs, its look, and the saves that players share.
 *
 * By Steve Brown of 80retro.com with a solid assist from Claude.
 *
 * @package TRS80_Player
 * @author  Steve Brown <steve@80retro.com> (https://stevebrown.net/)
 * @license GPL-2.0-or-later
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/* ------------------------------------------------------------------------
 * How the emulator looks and runs on the whole site.
 * --------------------------------------------------------------------- */

/** The looks that the site's owner can choose from. The first is the usual one. */
function trs80_player_looks() {
	return array(
		'silver' => __( 'Silver case with black keys', 'trs80-player' ),
		'green'  => __( 'Glowing green screen in a dark case', 'trs80-player' ),
		'amber'  => __( 'Glowing amber screen in a dark case', 'trs80-player' ),
		'cream'  => __( 'Cream case with light keys', 'trs80-player' ),
	);
}

function trs80_player_look() {
	$look = get_option( 'trs80_player_look', 'silver' );
	return is_string( $look ) && isset( trs80_player_looks()[ $look ] ) ? $look : 'silver';
}

/** A color as #rrggbb, or '' if it isn't one. The # can be left out. */
function trs80_player_color( $value ) {
	$value = is_string( $value ) ? strtolower( ltrim( trim( $value ), '#' ) ) : '';
	return preg_match( '/^[0-9a-f]{6}$/D', $value ) ? '#' . $value : '';
}

/** The color behind the text on the screen for the whole site, or '' for the look's own. */
function trs80_player_background() {
	return trs80_player_color( get_option( 'trs80_player_background', '' ) );
}

/** How fast disks are: "fast", which hurries while a program uses one, or "original". */
function trs80_player_disk_speed() {
	return 'original' === get_option( 'trs80_player_disk_speed', 'fast' ) ? 'original' : 'fast';
}

/** The part of the emulator page's address that is the same for every program. */
function trs80_player_site_args() {
	return array(
		'rom'   => wp_make_link_relative( admin_url( 'admin-ajax.php?action=trs80_player_rom' ) ),
		'saves' => wp_make_link_relative( admin_url( 'admin-ajax.php?action=trs80_player_saves' ) ),
		'look'  => trs80_player_look(),
		'disks' => trs80_player_disk_speed(),
	);
}

/**
 * A choice between no color of its own and one, as the settings page and the program's box show it.
 *
 * @param string $name    the field's name. The choice itself is in the same name with "_own".
 * @param string $color   the color, or ''.
 * @param string $without what no color of its own means.
 */
function trs80_player_background_fields( $name, $color, $without ) {
	?>
	<label><input type="radio" name="<?php echo esc_attr( $name ); ?>_own" value="0" <?php checked( '' === $color ); ?>> <?php echo esc_html( $without ); ?></label><br>
	<label><input type="radio" name="<?php echo esc_attr( $name ); ?>_own" value="1" <?php checked( '' !== $color ); ?>> <?php esc_html_e( 'This color:', 'trs80-player' ); ?></label>
	<input type="color" class="trs80-background" name="<?php echo esc_attr( $name ); ?>" value="<?php echo esc_attr( '' !== $color ? $color : '#374441' ); ?>" aria-label="<?php esc_attr_e( 'Background color', 'trs80-player' ); ?>" style="vertical-align:middle">
	<?php
}

/** What was chosen there, as a color or ''. The caller has checked the form. */
function trs80_player_posted_background( $name ) {
	// phpcs:disable WordPress.Security.NonceVerification.Missing
	if ( empty( $_POST[ $name . '_own' ] ) || ! isset( $_POST[ $name ] ) ) {
		return '';
	}
	return trs80_player_color( sanitize_text_field( wp_unslash( $_POST[ $name ] ) ) );
	// phpcs:enable
}

add_action( 'admin_init', function () {
	register_setting( 'trs80_player', 'trs80_player_look', array(
		'type'              => 'string',
		'default'           => 'silver',
		'sanitize_callback' => function ( $value ) {
			return is_string( $value ) && isset( trs80_player_looks()[ $value ] ) ? $value : 'silver';
		},
	) );
	register_setting( 'trs80_player', 'trs80_player_background', array(
		'type'              => 'string',
		'default'           => '',
		'sanitize_callback' => function ( $value ) {
			// The settings page also sends whether to use it. Anything else that saves it sends only the color.
			// phpcs:ignore WordPress.Security.NonceVerification.Missing -- WordPress has checked the form.
			return isset( $_POST['trs80_player_background_own'] ) ? trs80_player_posted_background( 'trs80_player_background' ) : trs80_player_color( $value );
		},
	) );
	register_setting( 'trs80_player', 'trs80_player_disk_speed', array(
		'type'              => 'string',
		'default'           => 'fast',
		'sanitize_callback' => function ( $value ) {
			return 'original' === $value ? 'original' : 'fast';
		},
	) );
} );

/** The emulator's rows in the settings page's table. */
function trs80_player_emulator_rows() {
	?>
	<tr>
		<th scope="row"><?php esc_html_e( 'Look of the emulator', 'trs80-player' ); ?></th>
		<td>
			<fieldset>
				<legend class="screen-reader-text"><?php esc_html_e( 'Look of the emulator', 'trs80-player' ); ?></legend>
				<?php foreach ( trs80_player_looks() as $value => $text ) : ?>
					<label><input type="radio" name="trs80_player_look" value="<?php echo esc_attr( $value ); ?>" <?php checked( trs80_player_look(), $value ); ?>> <?php echo esc_html( $text ); ?></label><br>
				<?php endforeach; ?>
			</fieldset>
			<p class="description"><?php esc_html_e( 'The glowing screens use their own text color in place of each program\'s. Players can still change it.', 'trs80-player' ); ?></p>
		</td>
	</tr>
	<tr>
		<th scope="row"><?php esc_html_e( 'Background of the screen', 'trs80-player' ); ?></th>
		<td>
			<fieldset>
				<legend class="screen-reader-text"><?php esc_html_e( 'Background of the screen', 'trs80-player' ); ?></legend>
				<?php trs80_player_background_fields( 'trs80_player_background', trs80_player_background(), __( 'Nearly black', 'trs80-player' ) ); ?>
			</fieldset>
			<p class="description"><?php esc_html_e( 'The color behind the text. A program can have its own, and players can choose a favorite with the Colors button. Darker colors keep the text easiest to read.', 'trs80-player' ); ?></p>
		</td>
	</tr>
	<tr>
		<th scope="row"><?php esc_html_e( 'Disk speed', 'trs80-player' ); ?></th>
		<td>
			<fieldset>
				<legend class="screen-reader-text"><?php esc_html_e( 'Disk speed', 'trs80-player' ); ?></legend>
				<label><input type="radio" name="trs80_player_disk_speed" value="fast" <?php checked( trs80_player_disk_speed(), 'fast' ); ?>> <?php esc_html_e( 'Fast: programs on disk start in seconds', 'trs80-player' ); ?></label><br>
				<label><input type="radio" name="trs80_player_disk_speed" value="original" <?php checked( trs80_player_disk_speed(), 'original' ); ?>> <?php esc_html_e( 'Original: as slow as the real drives', 'trs80-player' ); ?></label>
			</fieldset>
			<p class="description"><?php esc_html_e( 'Games run at their original speed either way.', 'trs80-player' ); ?></p>
		</td>
	</tr>
	<?php
}

/* ------------------------------------------------------------------------
 * The ROMs, which are kept in the database and not in a file that a link could find.
 * --------------------------------------------------------------------- */

/** The size of each ROM, by the model it is from. A Model 4 uses the Model III's. */
define( 'TRS80_PLAYER_ROM_SIZES', array( 1 => 0x3000, 3 => 0x3800 ) );

function trs80_player_rom_names() {
	return array(
		1 => __( 'Model I', 'trs80-player' ),
		3 => __( 'Model III and Model 4', 'trs80-player' ),
	);
}

/** A computer's ROM, or an empty string if the site doesn't have it. */
function trs80_player_rom( $model ) {
	$rom = base64_decode( (string) get_option( 'trs80_player_rom_' . intval( $model ), '' ), true );
	return false === $rom ? '' : $rom;
}

function trs80_player_send_rom() {
	// phpcs:ignore WordPress.Security.NonceVerification.Recommended -- it only reads.
	$model = isset( $_GET['model'] ) ? intval( $_GET['model'] ) : 0;
	$rom   = isset( TRS80_PLAYER_ROM_SIZES[ $model ] ) ? trs80_player_rom( $model ) : '';
	if ( '' === $rom ) {
		status_header( 404 );
		exit;
	}
	header( 'Content-Type: application/octet-stream' );
	header( 'Content-Length: ' . strlen( $rom ) );
	echo $rom; // phpcs:ignore WordPress.Security.EscapeOutput -- binary data.
	exit;
}
add_action( 'wp_ajax_trs80_player_rom', 'trs80_player_send_rom' );
add_action( 'wp_ajax_nopriv_trs80_player_rom', 'trs80_player_send_rom' );

/** Goes back to the settings page with a message about a ROM. */
function trs80_player_rom_return( $result ) {
	wp_safe_redirect( add_query_arg( 'trs80_rom', $result, admin_url( 'options-general.php?page=trs80-player' ) ) );
	exit;
}

add_action( 'admin_post_trs80_player_save_rom', function () {
	if ( ! current_user_can( 'manage_options' ) ) {
		wp_die( esc_html__( 'You can\'t change this site\'s settings.', 'trs80-player' ), 403 );
	}
	check_admin_referer( 'trs80_player_rom' );
	$model = isset( $_POST['model'] ) ? intval( $_POST['model'] ) : 0;
	if ( ! isset( TRS80_PLAYER_ROM_SIZES[ $model ] ) ) {
		trs80_player_rom_return( 'bad' );
	}
	if ( isset( $_POST['remove'] ) ) {
		delete_option( 'trs80_player_rom_' . $model );
		trs80_player_rom_return( 'removed' );
	}
	// phpcs:ignore WordPress.Security.ValidatedSanitizedInput.InputNotSanitized -- checked below.
	$rom = base64_decode( isset( $_POST['rom'] ) ? wp_unslash( $_POST['rom'] ) : '', true );
	if ( false === $rom || strlen( $rom ) !== TRS80_PLAYER_ROM_SIZES[ $model ] ) {
		trs80_player_rom_return( 'bad' );
	}
	update_option( 'trs80_player_rom_' . $model, base64_encode( $rom ), false );
	trs80_player_rom_return( 'saved' );
} );

/** The ROMs on the settings page. */
function trs80_player_rom_settings() {
	$results = array(
		'saved'   => array( 'success', __( 'The ROM is saved.', 'trs80-player' ) ),
		'removed' => array( 'success', __( 'The ROM is removed.', 'trs80-player' ) ),
		'bad'     => array( 'error', __( 'That ROM couldn\'t be saved. Please choose the files again.', 'trs80-player' ) ),
	);
	// phpcs:ignore WordPress.Security.NonceVerification.Recommended -- it only picks a message.
	$result = isset( $_GET['trs80_rom'] ) ? sanitize_key( $_GET['trs80_rom'] ) : '';
	if ( isset( $results[ $result ] ) ) :
		?>
		<div class="notice notice-<?php echo esc_attr( $results[ $result ][0] ); ?>"><p><?php echo esc_html( $results[ $result ][1] ); ?></p></div>
	<?php endif; ?>
	<h2 id="trs80-roms"><?php esc_html_e( 'ROMs', 'trs80-player' ); ?></h2>
	<p><?php esc_html_e( 'The emulator needs the ROM of each computer that your programs use. The plugin doesn\'t come with any, because they belong to their makers.', 'trs80-player' ); ?></p>
	<table class="form-table" role="presentation">
		<?php foreach ( trs80_player_rom_names() as $model => $name ) : ?>
		<tr>
			<th scope="row"><?php echo esc_html( $name ); ?></th>
			<td>
				<?php if ( '' === trs80_player_rom( $model ) ) : ?>
					<?php esc_html_e( 'No ROM yet', 'trs80-player' ); ?>
				<?php else : ?>
					<form method="post" action="<?php echo esc_url( admin_url( 'admin-post.php' ) ); ?>">
						<?php wp_nonce_field( 'trs80_player_rom' ); ?>
						<input type="hidden" name="action" value="trs80_player_save_rom">
						<input type="hidden" name="model" value="<?php echo esc_attr( (string) $model ); ?>">
						<?php esc_html_e( 'Ready', 'trs80-player' ); ?>
						<button type="submit" name="remove" value="1" class="button button-small" style="margin-left:1em"><?php esc_html_e( 'Remove', 'trs80-player' ); ?></button>
					</form>
				<?php endif; ?>
			</td>
		</tr>
		<?php endforeach; ?>
		<tr>
			<th scope="row"><label for="trs80-rom-files"><?php esc_html_e( 'Add a ROM', 'trs80-player' ); ?></label></th>
			<td>
				<form method="post" action="<?php echo esc_url( admin_url( 'admin-post.php' ) ); ?>">
					<?php wp_nonce_field( 'trs80_player_rom' ); ?>
					<input type="hidden" name="action" value="trs80_player_save_rom">
					<input type="hidden" name="model" value="">
					<input type="hidden" name="rom" value="">
					<input type="file" id="trs80-rom-files" multiple>
				</form>
				<p id="trs80-rom-message" role="status"></p>
				<p class="description"><?php esc_html_e( 'It works out which computer a ROM is for. A Model I ROM can be one file or two (ROM A and ROM B, which you can choose together). A Model III ROM can also be a MODELA/III file.', 'trs80-player' ); ?></p>
				<p class="description"><?php esc_html_e( 'Visitors\' browsers get the ROM when they play a program, since that\'s where the emulator runs.', 'trs80-player' ); ?></p>
			</td>
		</tr>
	</table>
	<?php
	trs80_player_rom_directions();
}

/** Shows a sentence whose [words in brackets] are links to these addresses, in order. */
function trs80_player_text_with_links( $text, $addresses ) {
	$parts = preg_split( '/\[([^\]]*)\]/', $text, -1, PREG_SPLIT_DELIM_CAPTURE );
	foreach ( $parts as $i => $part ) {
		if ( $i % 2 ) {
			echo '<a href="' . esc_url( $addresses[ ( $i - 1 ) / 2 ] ) . '">' . esc_html( $part ) . '</a>';
		} else {
			echo esc_html( $part );
		}
	}
}

/** Directions for getting the ROMs, and disks with a disk system. */
function trs80_player_rom_directions() {
	?>
	<h3><?php esc_html_e( 'How to get the ROMs', 'trs80-player' ); ?></h3>
	<p><strong><?php esc_html_e( 'Model III and Model 4 (one file does both)', 'trs80-player' ); ?></strong></p>
	<ol>
		<li><?php trs80_player_text_with_links( __( 'Download [ld4-631.iii] from [Tim Mann\'s TRS-80 pages]. It\'s part of LS-DOS, which he has permission to share, and it does the job of the Model III\'s ROM.', 'trs80-player' ), array( 'https://www.tim-mann.org/trs80/ld4-631.iii', 'https://www.tim-mann.org/xtrs.html' ) ); ?></li>
		<li><?php esc_html_e( 'Next to “Add a ROM” above, choose the file you downloaded. It\'s saved right away.', 'trs80-player' ); ?></li>
		<li><?php esc_html_e( '“Model III and Model 4” now says “Ready”.', 'trs80-player' ); ?></li>
	</ol>
	<p><strong><?php esc_html_e( 'Model I', 'trs80-player' ); ?></strong></p>
	<ol>
		<li><?php esc_html_e( 'Get the Level II BASIC ROM. We don\'t know of a copy that is clearly free to share, so there\'s no link here. You can copy it from a Model I of your own, or search the web for “TRS-80 Model I Level II ROM”. It\'s one file of 12K, or two files called ROM A and ROM B.', 'trs80-player' ); ?></li>
		<li><?php esc_html_e( 'If it came as a .zip file, unzip it.', 'trs80-player' ); ?></li>
		<li><?php esc_html_e( 'Next to “Add a ROM” above, choose the file. If there are two, choose both together.', 'trs80-player' ); ?></li>
		<li><?php esc_html_e( '“Model I” now says “Ready”.', 'trs80-player' ); ?></li>
	</ol>
	<p><?php esc_html_e( 'No Model I ROM? Many Model I BASIC programs also run on a Model III. Choose “Model III” as the computer in the program\'s Emulator box and try it.', 'trs80-player' ); ?></p>

	<h2><?php esc_html_e( 'LDOS and LS-DOS', 'trs80-player' ); ?></h2>
	<p><?php esc_html_e( 'These are disk systems, not ROMs, and the plugin doesn\'t come with them. BASIC, cassette and most .cmd programs don\'t need one. A disk image does, and usually has one on it already. If you want visitors to use LDOS or LS-DOS itself:', 'trs80-player' ); ?></p>
	<ol>
		<li><?php trs80_player_text_with_links( __( 'Download [LDOS for the Model I], [LDOS for the Model III] or [LS-DOS for the Model 4]. Their owners let anyone use them and pass them on.', 'trs80-player' ), array( 'https://www.tim-mann.org/trs80/ld1-531.zip', 'https://www.tim-mann.org/trs80/ld3-531.zip', 'https://www.tim-mann.org/trs80/ld4-631.zip' ) ); ?></li>
		<li><?php esc_html_e( 'Unzip it. The disk is the .dsk file. (For the Model I, use ld1-531.dsk.)', 'trs80-player' ); ?></li>
		<li><?php esc_html_e( 'Add a program under TRS-80 Programs. In its Emulator box, choose the .dsk file and the same computer. That computer\'s ROM has to be added too.', 'trs80-player' ); ?></li>
		<li><?php trs80_player_text_with_links( __( 'Put the owners\' copyright notice on the program\'s page, since they ask for it to stay with the disk. It\'s on [Tim Mann\'s Misosys page].', 'trs80-player' ), array( 'https://www.tim-mann.org/misosys.html' ) ); ?></li>
	</ol>
	<?php
}

/** The names of the ROMs that programs need and the site doesn't have. */
function trs80_player_missing_roms() {
	$missing = array();
	foreach ( trs80_player_rom_names() as $model => $name ) {
		if ( '' !== trs80_player_rom( $model ) ) {
			continue;
		}
		$programs = get_posts( array(
			'post_type'   => TRS80_PLAYER_POST_TYPE,
			'post_status' => array( 'publish', 'private' ),
			'fields'      => 'ids',
			'numberposts' => 1,
			'meta_query'  => array( // phpcs:ignore WordPress.DB.SlowDBQuery -- only while a ROM is missing.
				array( 'key' => '_trs80_file', 'value' => '', 'compare' => '!=' ),
				array( 'key' => '_trs80_model', 'value' => 1 === $model ? array( '1', '' ) : array( '3', '4' ), 'compare' => 'IN' ),
			),
		) );
		if ( $programs ) {
			$missing[] = $name;
		}
	}
	return $missing;
}

add_action( 'admin_notices', function () {
	if ( ! current_user_can( 'manage_options' ) ) {
		return;
	}
	$missing = trs80_player_missing_roms();
	if ( $missing ) {
		/* translators: %s: names of computers, such as "Model I" */
		$text = sprintf( __( 'Some of your TRS-80 programs can\'t run yet, because the site has no ROM for: %s.', 'trs80-player' ), implode( ', ', $missing ) );
		echo '<div class="notice notice-warning"><p>' . esc_html( $text ) . ' <a href="' . esc_url( admin_url( 'options-general.php?page=trs80-player#trs80-roms' ) ) . '">' . esc_html__( 'Add it in Settings', 'trs80-player' ) . '</a></p></div>';
	}
} );

/* ------------------------------------------------------------------------
 * What programs save on their disks. The player's browser keeps it, unless a program is set to
 * share it: then it is here, with the program, one entry for each part of the disk that changed.
 * --------------------------------------------------------------------- */

/** The most parts of a disk that a program can share: 256 of 256 bytes is 64K. */
define( 'TRS80_PLAYER_MOST_SAVES', 256 );
define( 'TRS80_PLAYER_SAVE_KEY', '_trs80_save_' );

/** The start of the names of a program's saves. Those of another disk file have another name. */
function trs80_player_save_prefix( $file ) {
	return TRS80_PLAYER_SAVE_KEY . substr( md5( $file ), 0, 12 ) . '_';
}

/** The program that shares what is saved on a disk file, or 0. */
function trs80_player_sharing_program( $file ) {
	if ( '' === $file ) {
		return 0;
	}
	$ids = get_posts( array(
		'post_type'   => TRS80_PLAYER_POST_TYPE,
		'post_status' => array( 'publish', 'private', 'draft', 'pending', 'future' ),
		'fields'      => 'ids',
		'numberposts' => 10,
		'orderby'     => 'ID',
		'order'       => 'ASC',
		'meta_query'  => array( // phpcs:ignore WordPress.DB.SlowDBQuery -- a site has few programs.
			array( 'key' => '_trs80_file', 'value' => $file ),
			array( 'key' => '_trs80_shared', 'value' => '1' ),
		),
	) );
	foreach ( $ids as $id ) {
		if ( 'publish' === get_post_status( $id ) || current_user_can( 'read_post', $id ) ) {
			return $id;
		}
	}
	return 0;
}

/** A program's shared saves by the part of the disk they are on. */
function trs80_player_saves( $post_id, $file ) {
	$prefix = trs80_player_save_prefix( $file );
	$saves  = array();
	foreach ( (array) get_post_meta( $post_id ) as $key => $values ) {
		if ( 0 === strpos( $key, $prefix ) ) {
			$saves[ substr( $key, strlen( $prefix ) ) ] = $values[0];
		}
	}
	return $saves;
}

function trs80_player_answer_saves() {
	nocache_headers();
	// phpcs:disable WordPress.Security.NonceVerification -- checked below, before anything is saved.
	$file    = isset( $_REQUEST['file'] ) ? esc_url_raw( trim( wp_unslash( $_REQUEST['file'] ) ) ) : '';
	$post_id = trs80_player_sharing_program( $file );
	if ( ! isset( $_POST['sectors'] ) ) {
		wp_send_json( array(
			'shared'  => 0 !== $post_id,
			'token'   => wp_create_nonce( 'trs80_player_saves' ),
			'sectors' => (object) ( $post_id ? trs80_player_saves( $post_id, $file ) : array() ),
		) );
	}
	// phpcs:enable
	if ( ! check_ajax_referer( 'trs80_player_saves', 'token', false ) || ! $post_id ) {
		wp_send_json( null, 403 );
	}
	$sectors = json_decode( wp_unslash( $_POST['sectors'] ), true ); // phpcs:ignore WordPress.Security.ValidatedSanitizedInput -- checked below.
	$saves   = trs80_player_saves( $post_id, $file );
	if ( ! is_array( $sectors ) || count( $saves + $sectors ) > TRS80_PLAYER_MOST_SAVES ) {
		wp_send_json( null, 400 );
	}
	foreach ( $sectors as $name => $sector ) {
		$bytes = is_string( $sector ) ? base64_decode( $sector, true ) : false;
		if ( ! preg_match( '/^\d{1,2}\.[01]\.\d{1,3}\.[sd]$/D', (string) $name ) || false === $bytes
			|| ! in_array( strlen( $bytes ), array( 129, 257, 513, 1025 ), true ) ) {
			wp_send_json( null, 400 );
		}
		$sectors[ $name ] = base64_encode( $bytes );
	}
	$prefix = trs80_player_save_prefix( $file );
	foreach ( $sectors as $name => $sector ) {
		update_post_meta( $post_id, $prefix . $name, $sector );
	}
	wp_send_json( true );
}
add_action( 'wp_ajax_trs80_player_saves', 'trs80_player_answer_saves' );
add_action( 'wp_ajax_nopriv_trs80_player_saves', 'trs80_player_answer_saves' );

/** Deletes everything that a program shares, also from disk files it had before. */
function trs80_player_clear_saves( $post_id ) {
	foreach ( array_keys( (array) get_post_meta( $post_id ) ) as $key ) {
		if ( 0 === strpos( $key, TRS80_PLAYER_SAVE_KEY ) ) {
			delete_post_meta( $post_id, $key );
		}
	}
}

/** The choice in the program's Emulator box. */
function trs80_player_saves_fields( $post_id, $file ) {
	$shared = '1' === get_post_meta( $post_id, '_trs80_shared', true );
	?>
	<fieldset style="margin:1em 0">
		<legend><strong><?php esc_html_e( 'What a program saves on its disk', 'trs80-player' ); ?></strong></legend>
		<label><input type="radio" name="trs80_shared" value="0" <?php checked( ! $shared ); ?>> <?php esc_html_e( 'Each player has their own, kept in their browser', 'trs80-player' ); ?></label><br>
		<label><input type="radio" name="trs80_shared" value="1" <?php checked( $shared ); ?>> <?php esc_html_e( 'Everyone shares it, like the high scores of an arcade machine', 'trs80-player' ); ?></label>
		<?php if ( trs80_player_saves( $post_id, $file ) ) : ?>
			<br><label><input type="checkbox" name="trs80_clear_saves" value="1"> <?php esc_html_e( 'Erase what is shared when I update this program', 'trs80-player' ); ?></label>
		<?php endif; ?>
		<br><span class="description"><?php esc_html_e( 'Only for programs that run from a disk file (.dsk, .jv1, .jv3 or .dmk).', 'trs80-player' ); ?></span>
	</fieldset>
	<?php
}

/** Saves that choice. The caller has checked the form. */
function trs80_player_save_shared( $post_id ) {
	// phpcs:disable WordPress.Security.NonceVerification.Missing
	update_post_meta( $post_id, '_trs80_shared', ! empty( $_POST['trs80_shared'] ) ? '1' : '0' );
	if ( ! empty( $_POST['trs80_clear_saves'] ) ) {
		trs80_player_clear_saves( $post_id );
	}
	// phpcs:enable
}
