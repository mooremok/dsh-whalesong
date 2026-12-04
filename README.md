# Whalesong · dsh-whalesong

English | [中文](README.zh.md)

A DeepSeek Harness (DSH) plugin that plays a sound when a conversation finishes — when the session goes from running to idle. It ships with a synthesized whale song and lets you use your own audio instead.

## Usage

1. Open the **Plugins** panel in the sidebar and find **Whalesong** in the installed list.
2. Open its page and use the **Sound settings** section:
   - **Enable the sound** — master switch; when off, a finished conversation stays silent.
   - **Volume** — affects the completion sound only; 0 is silent.
   - **Sound** — choose the default whale call or your uploaded audio.
   - **Upload audio…** — pick a local file (MP3, WAV, OGG, M4A, or anything else the browser can decode), up to 10 MB and 30 seconds. A successful upload switches to the custom sound automatically.
   - **Preview** — plays the selected sound immediately; a sound already playing is cut off.
   - **Remove custom audio** — deletes the uploaded file and returns to the default whale call.

The sound plays when any **user conversation** in the workspace finishes, including background sessions that are not on screen. Subagent sessions do not count, and neither do nested workflow or agent-team finishes. Several finishes within 1.2 seconds ring once, and a new sound replaces the one still playing.

## Default whale song

The default sound is synthesized in the browser and ships no audio file: three harmonically rich voices glide down and then back up in pitch, with slow vibrato, a low-pass filter, and a short feedback delay for a humpback-like moan. It needs no network, uses no storage, and includes no third-party recording rights.

## Storage

- Switch, volume, and chosen sound: browser `localStorage` (key `dsh.whalesong.prefs.v1`).
- Uploaded audio: browser IndexedDB (database `dsh-whalesong`).
- Nothing is uploaded to a server or written into DSH configuration. Clearing the page's browser data removes both; another browser or profile does not carry them over.

## Limitations

- Playback happens in the browser, so the DSH page must stay open. Minimizing the window or switching apps usually still rings as long as the page is not suspended.
- Browsers require a user interaction before playing audio. The first completion after a fresh page load, before you have clicked anything, can be blocked; pressing **Preview** once restores it.
- Whether a custom file plays depends on browser codec support. Files that cannot be decoded, exceed 30 seconds, or exceed 10 MB are refused at upload with a message.
- With several DSH pages open, each one rings.

## Development and installation

This package is a standard DSH bundle: `dsh.bundle.patch` inserts a `whalesong` row, `dsh.client` declares the browser half, and the Host half `index.js` is empty. There is no build step; the repository is the published artifact.

Install from GitHub (recommended):

```sh
dsh plugin --profile <name> add github:mooremok/dsh-whalesong#<40-char commit>
```

Pin a full commit for production. Without a pin the install follows the default branch, so later pushes change what runs.

Install from a local checkout:

```sh
dsh plugin --profile <name> add ./dsh-whalesong
```

Or use **Add plugin** in the DSH **Plugins** panel with the spec above. Disabling or removing the bundle stops the sound immediately.

## Publishing

- Repository: <https://github.com/mooremok/dsh-whalesong> (MIT; topics `dsh-plugin`, `deepseek-harness`, `dsh`).
- npm: publish `dsh-whalesong` with `pnpm publish --access public`, or ship a `pnpm pack` tarball, or list it in a plugin index (a static JSON; see the DSH docs).
- `engines.dsh` is `>=0.2.2-rc.5 <0.3.0`; installation checks the running DSH version.
- `author`, `repository`, and `homepage` already describe this repository; adjust them if you fork it.

## Compatibility

The plugin only uses DSH's public extension points: the `shell.overlay` slot (completion watch), the `plugins.bundle.config` slot (this page), the `useSessionStatus` / `useSessions` standard props, and the `locale` service. If a DSH release changes those client interfaces, the page or the sound can stop appearing; follow `docs/upgrade-guide/` then. `engines.dsh` at least prevents installing on an incompatible version.
