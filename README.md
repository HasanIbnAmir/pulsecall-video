# PulseCall — Smooth 1-on-1 Video Calling

A Telegram-inspired 1-on-1 WebRTC video calling app that runs **100% free on GitHub Pages** (static HTML/CSS/JS + PeerJS signaling, automatic HTTPS, zero backend required).

## Features
- **Instant Shareable Links**: Start a call to generate a `?call=xxx-xxxx-xxx` link — anyone who opens it joins immediately with their camera open.
- **Strict 1-on-1 Calls**: Automatically prevents a 3rd person from joining an active call.
- **Telegram-Style Smooth UI**:
  - Full-screen self-view while waiting, transitioning smoothly into a **draggable, corner-snapping floating PiP** once connected.
  - Auto-hiding top HUD with live **MM:SS call timer**, status dot, remote muted/camera-off indicators, and one-click **Copy Link**.
  - Bottom floating control dock: **Flip Camera**, **Video On/Off**, **Mic Mute/Unmute**, and **End Call**.

## Host Free on GitHub Pages

1. Log in to GitHub CLI (one time):
   ```powershell
   gh auth login
   ```
2. Create a public GitHub repo and push:
   ```powershell
   gh repo create pulsecall-video --public --source=. --remote=origin --push
   ```
3. Enable GitHub Pages (one command):
   ```powershell
   gh api -X POST repos/:owner/pulsecall-video/pages -f source[branch]=main -f source[path]=/
   ```
   Or in GitHub: **Settings → Pages → Branch: `main` / `/ (root)` → Save**.

Your live HTTPS video calling app will be available at:
`https://<your-github-username>.github.io/pulsecall-video/`

## Local Preview
```powershell
npm start
```
Then open `http://localhost:3000`.
