# Changelog

All notable changes to this project are documented here.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and the project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- `flows` (`figma_flows`): prototype interactions under a node or on a page — trigger, action (navigate, overlay, change variant, scroll to, URL, set variable, conditional), destination resolved to its name, transition with duration in ms and easing as CSS where it maps, the instance's variant axes, and the page's flow starting points.
- `node` now includes a node's raw `reactions`, `overflowDirection` and non-default `scrollBehavior`.
- `images` (`figma_images`): every distinct raster image used as a fill under a node or page — hash, original pixel size, scale mode, and the layers that show it.
- `image` (`figma_image`): the original uploaded file of one image (PNG/JPG/GIF/WebP bytes, not a render) by hash or by layer id. Always written to a file — `-o`/`out`, otherwise `figma-bridge-out/image-<hash>.<ext>` — never returned inline as base64.

### Fixed

- Looking up an unknown node id (a typo, an `I…;…` instance id) no longer falls back to loading every page, which never returned on large files and took the plugin down. The miss now fails at once with `Node … not found`; a page id loads only that page.

## [1.1.0]

### Added

- Agent skill in `skills/figma-bridge/`: teaches an agent to check the connection first, locate nodes cheaply before reading them, keep reads shallow, follow recipes (describe a screen, design tokens as CSS variables, build a component, capture a page, export icons) and respect the read-only / local-only limits. It works with any agent that reads Agent Skills, and through the CLI when MCP is not available.
- `skill install` / `skill path`: copies the skill to `~/.claude/skills/figma-bridge` (`--project` for `./.claude/skills`, `--dir` for any skills folder).
- Claude Code plugin marketplace (`.claude-plugin/`): one install brings the skill and the MCP server.
- `setup` reports whether the skill is installed.
- The MCP server's instructions tell the agent to call `figma_ping` first.

## [1.0.1]

### Fixed

- An MCP tool call sent right after `initialize` no longer fails with "plugin is not connected" instead of waiting for the plugin: overlapping relay starts now share one attempt.

## [1.0.0]

First public release as `@ubuligan/figma-bridge`.

### Added

- `figma_view` / `figma-bridge view`: a screen or node as an image, scaled so its longest edge fits `maxEdge` (default 1568 px). Over MCP the result is an image block, so Claude sees the design.
- `screens`: every frame, component or instance placed on a page or directly inside a section.
- `capture`: variables, styles, component sets, the screen list and one preview PNG per screen, written to one folder with a `capture.json` manifest.
- `plugin install` / `plugin path`: copies the Figma plugin to `~/.figma-bridge/plugin`, so the imported plugin survives `npx` cache changes. `--port` rewrites both plugin files.
- `setup`: a read-only first-time checklist that prints the exact `claude mcp add` line for your OS.
- `serve`: runs the relay in the foreground.
- Protocol handshake between the plugin and the server. An outdated plugin gets a "run `plugin install`" message instead of a confusing error.
- `FIGMA_BRIDGE_ROOT` chooses where answers are written.
- `png --maxEdge`.

### Changed

- One `figma-bridge` executable with subcommands. The MCP server is `figma-bridge mcp`.
- The plugin is named **figma-bridge** in Figma.
- Output defaults to `./figma-bridge-out/` in the folder you run from.
- CLI read commands start the relay themselves and wait briefly for the plugin. Exit codes are 0 (ok), 1 (runtime failure) and 2 (usage error). Answers go to stdout and everything else to stderr.
- The MCP server negotiates the protocol revision and reports the package version.
- `dump` is now an alias of `capture`.

### Security

- Writes are confined to the output root. A path outside it, including one supplied by a model, is refused.
- When `[::1]` is held by another program, the relay refuses to start, so the plugin can never end up talking to someone else's server.
