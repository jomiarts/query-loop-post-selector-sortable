(function () {
	'use strict';

	if (
		!window.wp ||
		!window.wp.element ||
		!window.wp.hooks ||
		!window.wp.compose ||
		!window.wp.components ||
		!window.wp.blockEditor ||
		!window.wp.data ||
		!window.wp.i18n
	) {
		return;
	}

	var el = window.wp.element.createElement;
	var Fragment = window.wp.element.Fragment;
	var useState = window.wp.element.useState;
	var useEffect = window.wp.element.useEffect;
	var useRef = window.wp.element.useRef;
	var useMemo = window.wp.element.useMemo;
	var addFilter = window.wp.hooks.addFilter;
	var createHigherOrderComponent = window.wp.compose.createHigherOrderComponent;
	var InspectorControls = window.wp.blockEditor.InspectorControls;
	var PanelBody = window.wp.components.PanelBody;
	var Spinner = window.wp.components.Spinner;
	var Button = window.wp.components.Button;
	var useSelect = window.wp.data.useSelect;
	var __ = window.wp.i18n.__;
	var sprintf = window.wp.i18n.sprintf;

	var TEXT_DOMAIN = 'query-loop-post-selector-sortable';

	/**
	 * Safely decode HTML entities (e.g. &#8217;, &amp;) and strip markup tags.
	 *
	 * @param {string} raw Raw post title string.
	 * @return {string} Clean readable title.
	 */
	var entityDecoder = null;
	function decodeTitle(raw) {
		if (!raw || typeof raw !== 'string') {
			return '';
		}
		var stripped = raw.replace(/<[^>]*>/g, '');
		if (typeof document === 'undefined') {
			return stripped;
		}
		if (!entityDecoder) {
			entityDecoder = document.createElement('textarea');
		}
		entityDecoder.innerHTML = stripped;
		return entityDecoder.value.trim();
	}

	/**
	 * Normalize raw stored qlpspSelectivePosts array into clean unique { id, title } items.
	 *
	 * @param {Array} list Raw attribute value.
	 * @return {Array<{id: number, title: string}>} Normalized list.
	 */
	function normalizeSelectedPosts(list) {
		if (!Array.isArray(list)) {
			return [];
		}
		var seen = {};
		var result = [];
		for (var i = 0; i < list.length; i++) {
			var item = list[i];
			if (!item) {
				continue;
			}
			var id = parseInt(typeof item === 'object' ? item.id : item, 10);
			if (!id || isNaN(id) || seen[id]) {
				continue;
			}
			seen[id] = true;
			var title =
				typeof item === 'object' && item.title
					? decodeTitle(String(item.title))
					: sprintf(__('Post #%d', TEXT_DOMAIN), id);
			result.push({ id: id, title: title });
		}
		return result;
	}

	/**
	 * Immutably reorder an array by moving an item from fromIndex to toIndex.
	 *
	 * @param {Array} items     Current list.
	 * @param {number} fromIdx  Source index.
	 * @param {number} toIdx    Destination index.
	 * @return {Array} Reordered shallow copy.
	 */
	function reorderArray(items, fromIdx, toIdx) {
		if (
			fromIdx === toIdx ||
			fromIdx < 0 ||
			toIdx < 0 ||
			fromIdx >= items.length ||
			toIdx >= items.length
		) {
			return items;
		}
		var copy = items.slice();
		var moved = copy.splice(fromIdx, 1)[0];
		copy.splice(toIdx, 0, moved);
		return copy;
	}

	/**
	 * Drag-handle SVG icon (6-dot grip).
	 */
	function GripIcon() {
		return el(
			'svg',
			{
				width: 14,
				height: 14,
				viewBox: '0 0 16 16',
				fill: 'currentColor',
				'aria-hidden': 'true',
				focusable: 'false',
			},
			el('circle', { cx: 5.5, cy: 3.5, r: 1.25 }),
			el('circle', { cx: 10.5, cy: 3.5, r: 1.25 }),
			el('circle', { cx: 5.5, cy: 8, r: 1.25 }),
			el('circle', { cx: 10.5, cy: 8, r: 1.25 }),
			el('circle', { cx: 5.5, cy: 12.5, r: 1.25 }),
			el('circle', { cx: 10.5, cy: 12.5, r: 1.25 })
		);
	}

	/**
	 * Arrow Up SVG icon.
	 */
	function ArrowUpIcon() {
		return el(
			'svg',
			{
				width: 14,
				height: 14,
				viewBox: '0 0 24 24',
				fill: 'none',
				stroke: 'currentColor',
				strokeWidth: 2.2,
				strokeLinecap: 'round',
				strokeLinejoin: 'round',
				'aria-hidden': 'true',
				focusable: 'false',
			},
			el('path', { d: 'M18 15l-6-6-6 6' })
		);
	}

	/**
	 * Arrow Down SVG icon.
	 */
	function ArrowDownIcon() {
		return el(
			'svg',
			{
				width: 14,
				height: 14,
				viewBox: '0 0 24 24',
				fill: 'none',
				stroke: 'currentColor',
				strokeWidth: 2.2,
				strokeLinecap: 'round',
				strokeLinejoin: 'round',
				'aria-hidden': 'true',
				focusable: 'false',
			},
			el('path', { d: 'M6 9l6 6 6-6' })
		);
	}

	/**
	 * Close/Remove SVG icon.
	 */
	function RemoveIcon() {
		return el(
			'svg',
			{
				width: 14,
				height: 14,
				viewBox: '0 0 24 24',
				fill: 'none',
				stroke: 'currentColor',
				strokeWidth: 2.2,
				strokeLinecap: 'round',
				strokeLinejoin: 'round',
				'aria-hidden': 'true',
				focusable: 'false',
			},
			el('path', { d: 'M18 6L6 18M6 6l12 12' })
		);
	}

	/**
	 * Searchable & Rearrangeable Selective Posts component.
	 */
	function SortablePostSelector(props) {
		var postType = props.postType || 'post';
		var selectedPosts = useMemo(
			function () {
				return normalizeSelectedPosts(props.value);
			},
			[props.value]
		);

		var searchState = useState('');
		var search = searchState[0];
		var setSearch = searchState[1];

		var debouncedState = useState('');
		var debouncedSearch = debouncedState[0];
		var setDebouncedSearch = debouncedState[1];

		var openState = useState(false);
		var isOpen = openState[0];
		var setIsOpen = openState[1];

		var activeSugState = useState(-1);
		var activeSuggestionIdx = activeSugState[0];
		var setActiveSuggestionIdx = activeSugState[1];

		var dragState = useState(null);
		var dragIndex = dragState[0];
		var setDragIndex = dragState[1];

		var overState = useState(null);
		var dropTarget = overState[0]; // { index, position: 'before' | 'after' }
		var setDropTarget = overState[1];

		var comboRef = useRef(null);

		// Debounce typing to keep REST lookups snappy.
		useEffect(
			function () {
				var timer = setTimeout(function () {
					setDebouncedSearch(search.trim());
				}, 180);
				return function () {
					clearTimeout(timer);
				};
			},
			[search]
		);

		// Close suggestion menu when clicking outside.
		useEffect(function () {
			function handleDocClick(event) {
				if (comboRef.current && !comboRef.current.contains(event.target)) {
					setIsOpen(false);
					setActiveSuggestionIdx(-1);
				}
			}
			document.addEventListener('mousedown', handleDocClick);
			return function () {
				document.removeEventListener('mousedown', handleDocClick);
			};
		}, []);

		// Fetch candidate posts by title search or numeric ID.
		var queryResult = useSelect(
			function (select) {
				var queryArgs = {
					per_page: 20,
					status: 'publish',
					orderby: 'date',
					order: 'desc',
				};

				if (debouncedSearch) {
					if (/^\d+$/.test(debouncedSearch)) {
						queryArgs.include = [parseInt(debouncedSearch, 10)];
					} else {
						queryArgs.search = debouncedSearch;
					}
				}

				var coreSelect = select('core');
				var coreDataSelect = select('core/data');
				var records = coreSelect.getEntityRecords('postType', postType, queryArgs);
				var resolving =
					coreDataSelect && typeof coreDataSelect.isResolving === 'function'
						? coreDataSelect.isResolving('core', 'getEntityRecords', [
								'postType',
								postType,
								queryArgs,
						  ])
						: records === null;

				return {
					posts: Array.isArray(records) ? records : [],
					isLoading: resolving,
				};
			},
			[debouncedSearch, postType]
		);

		// Filter out already-selected posts from suggestions.
		var selectedIdMap = useMemo(
			function () {
				var map = {};
				for (var i = 0; i < selectedPosts.length; i++) {
					map[selectedPosts[i].id] = true;
				}
				return map;
			},
			[selectedPosts]
		);

		var suggestions = useMemo(
			function () {
				var list = [];
				for (var i = 0; i < queryResult.posts.length; i++) {
					var p = queryResult.posts[i];
					if (!p || !p.id || selectedIdMap[p.id]) {
						continue;
					}
					var rawTitle =
						p.title && typeof p.title === 'object'
							? p.title.rendered
							: p.title || '';
					list.push({
						id: p.id,
						title:
							decodeTitle(rawTitle) ||
							sprintf(__('(No title) #%d', TEXT_DOMAIN), p.id),
					});
				}
				return list;
			},
			[queryResult.posts, selectedIdMap]
		);

		function addPost(postObj) {
			if (!postObj || !postObj.id || selectedIdMap[postObj.id]) {
				return;
			}
			var next = selectedPosts.concat([
				{ id: postObj.id, title: decodeTitle(postObj.title) },
			]);
			props.onChange(next);
			setSearch('');
			setDebouncedSearch('');
			setActiveSuggestionIdx(-1);
		}

		function removePost(index) {
			var next = selectedPosts.slice();
			next.splice(index, 1);
			props.onChange(next);
		}

		function movePost(fromIdx, toIdx) {
			var next = reorderArray(selectedPosts, fromIdx, toIdx);
			if (next !== selectedPosts) {
				props.onChange(next);
			}
		}

		function clearAll() {
			props.onChange([]);
		}

		function handleSearchKeyDown(event) {
			if (event.key === 'Escape') {
				setIsOpen(false);
				setActiveSuggestionIdx(-1);
				return;
			}
			if (!isOpen) {
				if (event.key === 'ArrowDown') {
					setIsOpen(true);
					setActiveSuggestionIdx(0);
					event.preventDefault();
				}
				return;
			}
			if (event.key === 'ArrowDown') {
				event.preventDefault();
				if (suggestions.length > 0) {
					setActiveSuggestionIdx(function (prev) {
						return (prev + 1) % suggestions.length;
					});
				}
			} else if (event.key === 'ArrowUp') {
				event.preventDefault();
				if (suggestions.length > 0) {
					setActiveSuggestionIdx(function (prev) {
						return prev <= 0 ? suggestions.length - 1 : prev - 1;
					});
				}
			} else if (event.key === 'Enter') {
				event.preventDefault();
				var pickIdx =
					activeSuggestionIdx >= 0 && activeSuggestionIdx < suggestions.length
						? activeSuggestionIdx
						: 0;
				if (suggestions[pickIdx]) {
					addPost(suggestions[pickIdx]);
				}
			}
		}

		// Drag-and-drop handlers (isolated from Gutenberg block drag listeners).
		function handleDragStart(index, event) {
			event.stopPropagation();
			setDragIndex(index);
			if (event.dataTransfer) {
				event.dataTransfer.effectAllowed = 'move';
				try {
					event.dataTransfer.setData('application/x-qlpss-index', String(index));
					event.dataTransfer.setData('text/plain', String(index));
				} catch (err) {
					// Ignore restricted dataTransfer environments.
				}
			}
		}

		function handleDragOver(index, event) {
			event.preventDefault();
			event.stopPropagation();
			if (event.dataTransfer) {
				event.dataTransfer.dropEffect = 'move';
			}
			if (dragIndex === null || dragIndex === index) {
				setDropTarget(null);
				return;
			}
			var rect = event.currentTarget.getBoundingClientRect();
			var midpoint = rect.top + rect.height / 2;
			var position = event.clientY < midpoint ? 'before' : 'after';

			if (
				!dropTarget ||
				dropTarget.index !== index ||
				dropTarget.position !== position
			) {
				setDropTarget({ index: index, position: position });
			}
		}

		function handleDrop(index, event) {
			event.preventDefault();
			event.stopPropagation();

			var sourceIdx = dragIndex;
			if (sourceIdx === null && event.dataTransfer) {
				var raw = event.dataTransfer.getData('application/x-qlpss-index');
				if (raw !== '') {
					sourceIdx = parseInt(raw, 10);
				}
			}

			if (sourceIdx !== null && !isNaN(sourceIdx) && sourceIdx !== index) {
				var rect = event.currentTarget.getBoundingClientRect();
				var placeAfter = event.clientY >= rect.top + rect.height / 2;
				var targetIdx = placeAfter ? index + 1 : index;
				if (sourceIdx < targetIdx) {
					targetIdx -= 1;
				}
				movePost(sourceIdx, targetIdx);
			}

			setDragIndex(null);
			setDropTarget(null);
		}

		function handleDragEnd(event) {
			if (event && event.stopPropagation) {
				event.stopPropagation();
			}
			setDragIndex(null);
			setDropTarget(null);
		}

		var postTypeLabel =
			postType.charAt(0).toUpperCase() + postType.slice(1).replace(/[-_]/g, ' ');
		var perPage = parseInt(props.perPage, 10) || 0;
		var exceedsPerPage = perPage > 0 && selectedPosts.length > perPage;

		return el(
			'div',
			{ className: 'qlpss-selector' },

			// Search & Add combobox
			el(
				'div',
				{ className: 'qlpss-search-wrap', ref: comboRef },
				el(
					'label',
					{
						className: 'qlpss-label',
						htmlFor: 'qlpss-search-input-' + props.clientId,
					},
					sprintf(__('Add %s', TEXT_DOMAIN), postTypeLabel)
				),
				el(
					'div',
					{ className: 'qlpss-input-row' },
					el('input', {
						id: 'qlpss-search-input-' + props.clientId,
						type: 'text',
						className: 'qlpss-search-input components-text-control__input',
						value: search,
						autoComplete: 'off',
						placeholder: __(
							'Search by title or Post ID…',
							TEXT_DOMAIN
						),
						onFocus: function () {
							setIsOpen(true);
						},
						onChange: function (event) {
							setSearch(event.target.value);
							setIsOpen(true);
							setActiveSuggestionIdx(-1);
						},
						onKeyDown: handleSearchKeyDown,
						'aria-expanded': isOpen ? 'true' : 'false',
						'aria-autocomplete': 'list',
						role: 'combobox',
					}),
					queryResult.isLoading &&
						el('span', { className: 'qlpss-spinner-wrap' }, el(Spinner, null))
				),

				// Suggestions dropdown
				isOpen &&
					el(
						'div',
						{
							className: 'qlpss-dropdown',
							role: 'listbox',
							'aria-label': __('Matching posts', TEXT_DOMAIN),
						},
						suggestions.length > 0
							? suggestions.map(function (item, idx) {
									var isActive = idx === activeSuggestionIdx;
									return el(
										'button',
										{
											key: item.id,
											type: 'button',
											role: 'option',
											'aria-selected': isActive ? 'true' : 'false',
											className:
												'qlpss-suggestion' + (isActive ? ' is-active' : ''),
											onMouseDown: function (event) {
												// Prevent input blur before click registers.
												event.preventDefault();
												addPost(item);
											},
										},
										el(
											'span',
											{ className: 'qlpss-suggestion-title' },
											item.title
										),
										el(
											'span',
											{ className: 'qlpss-suggestion-meta' },
											'#' + item.id
										)
									);
							  })
							: el(
									'div',
									{ className: 'qlpss-empty-suggestions' },
									queryResult.isLoading
										? __('Searching…', TEXT_DOMAIN)
										: __('No matching posts available.', TEXT_DOMAIN)
							  )
					)
			),

			// Selected & Sortable Order List
			selectedPosts.length > 0
				? el(
						'div',
						{ className: 'qlpss-selected-section' },
						el(
							'div',
							{ className: 'qlpss-selected-header' },
							el(
								'span',
								{ className: 'qlpss-selected-heading' },
								sprintf(
									__('Selected Order (%d)', TEXT_DOMAIN),
									selectedPosts.length
								)
							),
							el(
								'button',
								{
									type: 'button',
									className: 'qlpss-clear-btn',
									onClick: clearAll,
								},
								__('Clear all', TEXT_DOMAIN)
							)
						),
						el(
							'p',
							{ className: 'qlpss-help-text' },
							__(
								'Drag items or use the arrows to rearrange display order.',
								TEXT_DOMAIN
							)
						),
						el(
							'ul',
							{
								className: 'qlpss-sortable-list',
								'aria-label': __('Selected posts order', TEXT_DOMAIN),
							},
							selectedPosts.map(function (item, idx) {
								var rowClasses = ['qlpss-sortable-item'];
								if (dragIndex === idx) {
									rowClasses.push('is-dragging');
								}
								if (dropTarget && dropTarget.index === idx) {
									rowClasses.push('is-drop-' + dropTarget.position);
								}

								return el(
									'li',
									{
										key: item.id,
										className: rowClasses.join(' '),
										draggable: true,
										onDragStart: function (e) {
											handleDragStart(idx, e);
										},
										onDragOver: function (e) {
											handleDragOver(idx, e);
										},
										onDrop: function (e) {
											handleDrop(idx, e);
										},
										onDragEnd: handleDragEnd,
									},
									el(
										'span',
										{
											className: 'qlpss-drag-handle',
											title: __('Drag to reorder', TEXT_DOMAIN),
										},
										el(GripIcon, null)
									),
									el(
										'span',
										{ className: 'qlpss-order-badge' },
										String(idx + 1)
									),
									el(
										'div',
										{ className: 'qlpss-item-text' },
										el(
											'span',
											{
												className: 'qlpss-item-title',
												title: item.title,
											},
											item.title
										),
										el(
											'span',
											{ className: 'qlpss-item-id' },
											'ID: ' + item.id
										)
									),
									el(
										'div',
										{
											className: 'qlpss-item-actions',
											draggable: false,
											onMouseDown: function (e) {
												e.stopPropagation();
											},
										},
										el(
											'button',
											{
												type: 'button',
												className: 'qlpss-icon-btn',
												disabled: idx === 0,
												'aria-label': sprintf(
													__('Move "%s" up', TEXT_DOMAIN),
													item.title
												),
												title: __('Move up', TEXT_DOMAIN),
												onClick: function () {
													movePost(idx, idx - 1);
												},
											},
											el(ArrowUpIcon, null)
										),
										el(
											'button',
											{
												type: 'button',
												className: 'qlpss-icon-btn',
												disabled: idx === selectedPosts.length - 1,
												'aria-label': sprintf(
													__('Move "%s" down', TEXT_DOMAIN),
													item.title
												),
												title: __('Move down', TEXT_DOMAIN),
												onClick: function () {
													movePost(idx, idx + 1);
												},
											},
											el(ArrowDownIcon, null)
										),
										el(
											'button',
											{
												type: 'button',
												className: 'qlpss-icon-btn is-remove',
												'aria-label': sprintf(
													__('Remove "%s"', TEXT_DOMAIN),
													item.title
												),
												title: __('Remove', TEXT_DOMAIN),
												onClick: function () {
													removePost(idx);
												},
											},
											el(RemoveIcon, null)
										)
									)
								);
							})
						)
				  )
				: el(
						'p',
						{ className: 'qlpss-empty-note' },
						__(
							'No posts selected yet. Leave empty to use automatic Query Loop sorting.',
							TEXT_DOMAIN
						)
				  ),

			// Helpful perPage mismatch helper
			exceedsPerPage &&
				el(
					'div',
					{ className: 'qlpss-perpage-notice' },
					el(
						'p',
						null,
						sprintf(
							__(
								'You selected %1$d posts, but Items per page is currently %2$d.',
								TEXT_DOMAIN
							),
							selectedPosts.length,
							perPage
						)
					),
					el(
						Button,
						{
							variant: 'secondary',
							size: 'small',
							onClick: function () {
								if (typeof props.onSyncPerPage === 'function') {
									props.onSyncPerPage(selectedPosts.length);
								}
							},
						},
						sprintf(
							__('Set Items per page to %d', TEXT_DOMAIN),
							selectedPosts.length
						)
					)
				)
		);
	}

	/**
	 * Dedicated InspectorControls wrapper mounted ONLY for core/query blocks.
	 */
	function SelectivePostsInspector(props) {
		var currentQuery =
			props.attributes && props.attributes.query ? props.attributes.query : {};
		var postType = currentQuery.postType || 'post';
		var inherit = Boolean(currentQuery.inherit);
		var selectivePosts = Array.isArray(currentQuery.qlpspSelectivePosts)
			? currentQuery.qlpspSelectivePosts
			: [];
		var prevPostTypeRef = useRef(postType);

		// Reset selections ONLY when Post Type actually changes (e.g., post -> page).
		useEffect(
			function () {
				if (prevPostTypeRef.current !== postType) {
					prevPostTypeRef.current = postType;
					if (selectivePosts.length > 0) {
						props.setAttributes({
							query: Object.assign({}, currentQuery, {
								qlpspSelectivePosts: [],
							}),
						});
					}
				}
			},
			[postType]
		);

		if (inherit) {
			return null;
		}

		return el(
			InspectorControls,
			null,
			el(
				PanelBody,
				{
					title: __('Selective Posts', TEXT_DOMAIN),
					initialOpen: true,
				},
				el(SortablePostSelector, {
					clientId: props.clientId,
					postType: postType,
					perPage: currentQuery.perPage,
					value: selectivePosts,
					onChange: function (nextSelectivePosts) {
						props.setAttributes({
							query: Object.assign({}, currentQuery, {
								qlpspSelectivePosts: nextSelectivePosts,
							}),
						});
					},
					onSyncPerPage: function (newPerPage) {
						props.setAttributes({
							query: Object.assign({}, currentQuery, {
								perPage: newPerPage,
							}),
						});
					},
				})
			)
		);
	}

	var withSortableSelectivePosts = createHigherOrderComponent(function (
		BlockEdit
	) {
		return function (props) {
			if (props.name !== 'core/query') {
				return el(BlockEdit, props);
			}
			return el(
				Fragment,
				null,
				el(BlockEdit, props),
				el(SelectivePostsInspector, props)
			);
		};
	},
	'withSortableSelectivePosts');

	addFilter(
		'editor.BlockEdit',
		'qlpss/with-sortable-selective-posts',
		withSortableSelectivePosts
	);
})();
