# Roadmap

The viewer already handles the main ChatGPT export paths. The next iterations focus on compatibility, polish, and performance.

## Rendering and navigation

- Harden branch layout for deeply nested and collapsed agentic conversations.
- Keep graph controls, minimaps, legends, and tooltips visually consistent in both themes.
- Expand coverage for voice messages, file attachments, citations, and uncommon content blocks.
- Add regression fixtures for Markdown, LaTeX, branch selection, and active-path behavior.

## Search and analytics

- Refine the global search dialog at narrow viewport sizes.
- Improve model color assignment and legends for large model sets.
- Add day/week/month/year aggregation and a polished date-range brush.
- Verify that every activity chart uses the complete imported date range.

## Performance and quality

- Split the largest application bundles into lazy-loaded views.
- Add automated tests for parsing, tree construction, storage migrations, and exports.
- Measure very large exports and reduce peak memory use during ZIP extraction.
