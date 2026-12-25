# FIT80

Your 12-week programme as a phone app. There are two ways to use it. They do not share data, so pick one before you start logging.

## 1. Inside Claude (ready now)

Open the FIT80 artifact on your phone while signed in to Claude. It is private to you, syncs across your devices and includes "Ask the coach". It needs a connection to open.

## 2. As its own home-screen app (works offline)

This folder is a complete installable web app. It needs to sit on any https web host.

1. Create an account with a static host, for example Netlify, Cloudflare Pages or GitHub Pages.
2. Upload the contents of this folder (`FIT80-app.zip` is the same thing, ready to upload).
3. Open the address on your phone.
   - iPhone: Safari, Share, Add to Home Screen.
   - Android: Chrome, menu, Install app.

What you log stays on the phone. The hosted files are reachable by anyone who has the address, and they include your plan (age, height, weights and wrist history), so keep the address to yourself or turn on the host's password protection. "Ask the coach" is not available in this version. Make a backup from Settings now and then.

## Where things are

- `data.js`: exercises, workouts, swims, weekly templates, foods, menus. Edit this to change the plan.
- `core.js`: storage, sync, calorie targets, weight progression, the coach rules, calendar export.
- `player.js`: workout logger, timers, swim counter.
- `ui.js` and `style.css`: screens and look.
- `sw.js`: offline support. Change `fit80-v1` to `fit80-v2` (and so on) whenever you change a file.

## What the app added to the PDF

The PDF prints only Monday's menu, so Tuesday to Sunday are new, written to the same calorie and protein targets. Also new: the busy and high-energy week details, the mobility routine, warm-up and cool-down moves, the wrist-free workout, restaurant calorie estimates, starting weights for gym machines, and the exact thresholds the coach uses.
