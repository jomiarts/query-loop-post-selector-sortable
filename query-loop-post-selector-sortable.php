<?php

/**
 * Plugin Name:       Query Loop Post Selector (Sortable)
 * Description:       Hand-pick and rearrange Selective Posts inside any native WordPress Query Loop block using drag-and-drop or up/down controls. Preserves exact manual order in both the editor preview and frontend.
 * Requires at least: 6.1
 * Requires PHP:      7.4
 * Version:           1.1.0
 * Author:            Hirojo C. Takahashi
 * Author URI: 		  https://github.com/jomiarts
 * License:           GPL-2.0-or-later
 * License URI:       https://www.gnu.org/licenses/gpl-2.0.html
 * Text Domain:       query-loop-post-selector-sortable
 *
 * @package           QueryLoopPostSelectorSortable
 */

if (! defined('ABSPATH')) {
	exit;
}

if (! defined('QLPSS_VERSION')) {
	define('QLPSS_VERSION', '1.1.0');
}

if (! defined('QLPSS_DIR_PATH')) {
	define('QLPSS_DIR_PATH', plugin_dir_path(__FILE__));
}

if (! defined('QLPSS_PLUGIN_URL')) {
	define('QLPSS_PLUGIN_URL', plugin_dir_url(__FILE__));
}

if (! class_exists('QLPSS_Query_Loop_Post_Selector_Sortable')) {

	/**
	 * Main plugin class extending WordPress core/query with rearrangeable Selective Posts.
	 *
	 * Uses the `qlpspSelectivePosts` query attribute key for seamless drop-in compatibility
	 * with existing blocks configured using Query Loop Post Selector.
	 */
	class QLPSS_Query_Loop_Post_Selector_Sortable
	{

		/**
		 * Register WordPress hooks.
		 */
		public function __construct()
		{
			add_action('enqueue_block_editor_assets', array($this, 'enqueue_editor_assets'));
			add_filter('query_loop_block_query_vars', array($this, 'apply_frontend_query'), 10, 3);
			add_action('init', array($this, 'register_rest_query_filters'), 20);
			add_action('admin_notices', array($this, 'maybe_render_duplicate_plugin_notice'));
		}

		/**
		 * Extract and sanitize an ordered, deduplicated list of positive post IDs
		 * from the `qlpspSelectivePosts` attribute array.
		 *
		 * @param mixed $raw_posts Raw attribute or REST parameter value.
		 * @return int[] Ordered unique positive post IDs.
		 */
		public static function extract_ordered_post_ids($raw_posts)
		{
			if (! is_array($raw_posts) || empty($raw_posts)) {
				return array();
			}

			$post_ids = array();
			foreach ($raw_posts as $item) {
				$id = 0;
				if (is_array($item) && isset($item['id'])) {
					$id = absint($item['id']);
				} elseif (is_object($item) && isset($item->id)) {
					$id = absint($item->id);
				} elseif (is_numeric($item)) {
					$id = absint($item);
				}

				if ($id > 0 && ! in_array($id, $post_ids, true)) {
					$post_ids[] = $id;
				}
			}

			return $post_ids;
		}

		/**
		 * Apply ordered Selective Posts to a Query Loop block on the frontend.
		 *
		 * @param array    $query Current WP_Query arguments.
		 * @param WP_Block $block Block instance.
		 * @param int      $page  Current pagination page.
		 * @return array Updated WP_Query arguments.
		 */
		public function apply_frontend_query($query, $block, $page = 1)
		{
			if (! ($block instanceof WP_Block)) {
				return $query;
			}

			$raw_selective = isset($block->context['query']['qlpspSelectivePosts'])
				? $block->context['query']['qlpspSelectivePosts']
				: array();

			$post_ids = self::extract_ordered_post_ids($raw_selective);
			if (empty($post_ids)) {
				return $query;
			}

			$query['post__in']            = $post_ids;
			$query['orderby']             = 'post__in';
			$query['ignore_sticky_posts'] = true;

			// Clear fallback offsets or sticky exclusions that would hide hand-picked posts.
			if ((int) $page <= 1) {
				$query['offset'] = 0;
			}
			unset($query['post__not_in']);

			return $query;
		}

		/**
		 * Attach REST API query filters for every public post type so the Block/Site Editor
		 * live preview reflects the exact rearranged order in real time.
		 *
		 * @return void
		 */
		public function register_rest_query_filters()
		{
			$post_types = get_post_types(array('show_in_rest' => true), 'names');
			if (! is_array($post_types)) {
				return;
			}

			foreach ($post_types as $post_type) {
				add_filter(sprintf('rest_%s_query', $post_type), array($this, 'apply_rest_query'), 10, 2);
			}
		}

		/**
		 * Apply ordered Selective Posts to REST API queries inside the Block/Site Editor.
		 *
		 * @param array           $args    WP_Query arguments.
		 * @param WP_REST_Request $request REST API request.
		 * @return array Updated WP_Query arguments.
		 */
		public function apply_rest_query($args, $request)
		{
			if (! ($request instanceof WP_REST_Request) || ! $request->has_param('qlpspSelectivePosts')) {
				return $args;
			}

			$post_ids = self::extract_ordered_post_ids($request->get_param('qlpspSelectivePosts'));
			if (empty($post_ids)) {
				return $args;
			}

			$args['post__in']            = $post_ids;
			$args['orderby']             = 'post__in';
			$args['ignore_sticky_posts'] = true;

			$paged = (int) $request->get_param('page');
			if ($paged <= 1) {
				$args['offset'] = 0;
			}
			unset($args['post__not_in']);

			return $args;
		}

		/**
		 * Enqueue Block/Site Editor script and stylesheet with proper cache-busting versions.
		 *
		 * @return void
		 */
		public function enqueue_editor_assets()
		{
			$js_path  = QLPSS_DIR_PATH . 'assets/js/editor.js';
			$css_path = QLPSS_DIR_PATH . 'assets/css/editor.css';

			$js_ver  = file_exists($js_path) ? QLPSS_VERSION . '.' . filemtime($js_path) : QLPSS_VERSION;
			$css_ver = file_exists($css_path) ? QLPSS_VERSION . '.' . filemtime($css_path) : QLPSS_VERSION;

			wp_enqueue_style(
				'qlpss-editor-style',
				QLPSS_PLUGIN_URL . 'assets/css/editor.css',
				array('wp-components'),
				$css_ver
			);

			wp_enqueue_script(
				'qlpss-editor-script',
				QLPSS_PLUGIN_URL . 'assets/js/editor.js',
				array(
					'wp-block-editor',
					'wp-components',
					'wp-compose',
					'wp-data',
					'wp-element',
					'wp-hooks',
					'wp-i18n',
				),
				$js_ver,
				true
			);
		}

		/**
		 * Warn admins gently if the original Query Loop Post Selector plugin is also active
		 * so the Selective Posts panel does not appear twice in the sidebar.
		 *
		 * @return void
		 */
		public function maybe_render_duplicate_plugin_notice()
		{
			if (! current_user_can('activate_plugins')) {
				return;
			}

			if (class_exists('QLPSP_Query_Loop_Post_Selector')) {
				echo '<div class="notice notice-warning is-dismissible"><p>';
				echo wp_kses_post(
					__(
						'<strong>Query Loop Post Selector (Sortable):</strong> The original <em>Query Loop Post Selector</em> plugin is still active. Please deactivate the original plugin on the Plugins screen to avoid duplicate "Selective Posts" panels. Your existing selected posts are preserved automatically.',
						'query-loop-post-selector-sortable'
					)
				);
				echo '</p></div>';
			}
		}
	}

	new QLPSS_Query_Loop_Post_Selector_Sortable();
}
