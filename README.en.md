# gbpet · Grok Desktop Pet

[简体中文](README.md) | **English**

A Windows desktop pet built with **Electron + Vue 3 + TypeScript**. This little black ball with white eyes follows your cursor, plays expressive animations, and reacts to what Grok Bot is doing.

The SVG character and animation engine are based on **bloub**, with Vite handling the frontend build.

## Features

- **Desktop companion**: A transparent, frameless, always-on-top window with click-through behavior in empty areas and no taskbar entry.
- **Cursor tracking**: The pet looks toward your cursor even when it moves over other windows. You can disable this in the context menu.
- **Dragging and interaction**: Drag to reposition the pet, double-click for a random expression, or let it occasionally animate while idle.
- **14 animation states**: Idle, thinking, wink, wide eyes, orbit, comet, burst, notification, exclamation, alert, sleep, play, egg, and hexagon.
- **Grok Bot integration**: Click to open or focus Grok Bot. Hook events turn prompts, tool calls, completions, failures, and notifications into animations.
- **Tray controls and settings**: Choose from 64, 84, 108, or 136 px sizes, trigger animations, reset the position, or quit. Position and preferences are saved locally.

## Getting Started

The desktop integration currently relies on Windows PowerShell and Windows window APIs, so use it on **Windows**. Install Git, Node.js, and npm. Node.js 22.12.0 or later satisfies the current Vite dependency requirement.

```powershell
git clone https://github.com/banyue555/gbpet.git
cd gbpet
npm install
npm start
```

`npm start` builds the frontend and launches the pet. If the repository is private, cloning requires a GitHub account with access.

| Command | Purpose |
| --- | --- |
| `npm run build` | Build the frontend into `dist/` |
| `npm start` | Build the frontend and launch Electron |
| `npm run pet` | Launch Electron directly; requires an existing `dist/` build |

After installing dependencies and building once, you can also double-click `启动桌宠.bat` (the Windows launch script). Rebuild after changing frontend code to see your changes.

The repository also includes `pnpm-lock.yaml`. If you use pnpm, first replace the placeholder text for `allowBuilds.electron` in `pnpm-workspace.yaml` with the boolean value `true` to allow Electron's installation scripts, then install dependencies.

## Controls

The current application menus are in Chinese. The labels below identify the relevant menu items.

| Action | Result |
| --- | --- |
| Click the pet or tray icon | Open or focus Grok Bot |
| Double-click the pet | Play a random interaction animation |
| Hold the left mouse button and drag | Move the pet and save its position |
| Right-click the pet or tray icon | Adjust size, cursor tracking, and idle animations, or choose an animation manually |
| Select “显示 / 重置回右下角” (Show / Reset to bottom right) | Move the pet to the bottom-right corner of the primary screen |
| Select “退出桌宠” (Quit desktop pet) | Close the application |

## Grok Bot Integration

The pet can run and respond to mouse interactions on its own. Opening Grok Bot and monitoring its status require a local Grok Bot installation and the corresponding configuration.

### Desktop App Paths

The current configuration in `electron/main.cjs` uses:

- `GROK_BOT_EXE`: Defaults to `D:\grok\Grok Bot\Grok Bot.exe`. Change this constant if your installation is elsewhere.
- Runtime status: Reads the process ID from `%APPDATA%\Grok Bot\desktop-status.json`.
- Activity feedback: Watches the modification time of `%APPDATA%\Grok Bot\dune-reliability\outbox.v1.jsonl`.

These files are produced by Grok Bot. If your version does not create them, runtime status and activity feedback may be unavailable. If the default executable cannot be found, the pet attempts to open the app through the `grokbot://app` protocol.

### Hook Events

A sample configuration is provided in `grok-hooks/grok-pet.json`. Integrate it using the Hook configuration mechanism supported by your Grok client. Starting the pet does not install this configuration automatically.

While running, the pet serves a local endpoint at `127.0.0.1:17321`:

- `POST /hook`: Receive an event and play the corresponding animation.
- `GET /health`: Check service status.

For example, send a thinking event from PowerShell while the pet is running:

```powershell
Invoke-RestMethod -Uri 'http://127.0.0.1:17321/hook' -Method Post -ContentType 'application/json' -Body '{"event":"UserPromptSubmit"}'
```

You can also specify an animation using `state` and `durationMs`, for example `{"state":"wink","durationMs":2000}`. Local port `17321` must be available.

## Project Structure

```text
electron/       Electron main process, window, tray, Hook server, and preload bridge
src/App.vue     Pet interactions, configuration updates, and state transitions
src/PetBot.vue  SVG pet rendering component
src/bot/        Animation engine, shapes, expressions, and state definitions
grok-hooks/     Sample Grok Hook configuration
third_party/    Third-party license notices
启动桌宠.bat    Windows launch script
```

Settings, logs, and Chromium caches are stored in the project's `user-data/` directory. The main log is `user-data/main.log`, and preferences are saved in `user-data/pet-settings.json`. The `node_modules/`, `dist/`, and `user-data/` directories are excluded from source control through `.gitignore`.

## Acknowledgments

Thanks to bloub for the SVG character and animation implementation. Its MIT license and copyright notice are preserved in [third_party/bloub-LICENSE.txt](third_party/bloub-LICENSE.txt).
