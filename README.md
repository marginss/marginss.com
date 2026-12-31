# marginss.com

Source code for [marginss.com](https://marginss.com), a personal homepage with live activity charts, a project gallery and a meadow at the bottom of the page. Built with plain HTML, CSS and JavaScript, without a framework or runtime dependencies, and hosted on Cloudflare Workers.

The previous homepage lives on at [marginss.com/meadow](https://marginss.com/meadow). Its source is in [marginss/archived-homepage](https://github.com/marginss/archived-homepage).

## Features

- Two charts for GitHub contributions and AI tokens, with a daily grid for the current year and a bar per month for all time
- Exact counts for each day by mouse, touch or keyboard, updated on the page once per minute
- Light and dark themes that follow the system until a visitor picks one
- A project gallery with looping previews that play only while they are in view
- Drifting clouds and grass that bends with the pointer, loaded after the visible page so they never hold it up
- Fallbacks for browsers without WebGL2 and support for reduced motion and data saver
- One template that builds both the website and a single offline HTML file

## Run locally

You need Node 22.24 or newer. There is nothing to install.

```bash
npm run build
```

This writes `index.html`, a self-contained page that opens straight from disk. A fresh clone has no counts, so its charts start empty.

The website itself also includes the old homepage. Clone both repositories next to each other to build it into `dist/`:

```bash
git clone https://github.com/marginss/marginss.com.git
git clone https://github.com/marginss/archived-homepage.git homepage
cd marginss.com
npm run site
npx wrangler dev
```

## Make it yours

The profile, links and tech stack are plain HTML in `page.html`. To add a project, copy an `<article class="project">` inside `.project-grid` and change its links, text and preview. Use a linked image for a still, or a button with a muted video for a loop:

```html
<article class="project">
  <button type="button" class="project-preview" aria-label="Play Night Ride preview">
    <video muted loop playsinline preload="none" data-poster="assets/ride-cover.webp" src="assets/ride.mp4" aria-hidden="true"></video>
  </button>
  <div class="project-links">
    <h3><a href="https://marginss.com/nightride/">Night Ride</a></h3>
  </div>
  <p>Turn a YouTube playlist into a pixel-art road trip on desktop.</p>
</article>
```

Files in `assets/` are picked up from the page by name. Run the build again after every change.

## How it works

| Path | Purpose |
| --- | --- |
| `page.html` | The page template with the profile, tech stack and projects |
| `style.css`, `controls.css`, `calendars.css`, `projects.css` | Themes and layout, buttons, charts and gallery |
| `calendars.js` | Draws both charts, handles selection and fetches new counts |
| `app.js`, `projects.js` | Theme switch, labels, navigation and video previews |
| `later.js` | Starts the project covers, clouds and grass once the page has loaded, or as soon as they come close |
| `grass/` | The hill, its blades, how they bend, and the animation loop |
| `tools/build.mjs`, `tools/site.mjs` | Build the offline page and the website with hashed file names |
| `tools/meadow.mjs` | Packages the old homepage for `/meadow` |
| `deploy/worker.mjs` | Serves the files, sets caching and security headers, and stores and returns the counts |
| `deploy/` | Timers that collect and publish the counts, described in [its README](deploy/README.md) |

Cells follow the square root of the count, so a day four times as large sits twice as far along the color scale. All days are counted in Berlin time.

## Checks

| Command | Checks |
| --- | --- |
| `npm test` | Collectors, the worker, and the contrast of labels and buttons in both themes |
| `npm run check:site` | Live updates, loading order and the old homepage in the finished website |
| `python3 tools/smoke.py` | Layout, navigation, previews and the meadow at six window sizes |
| `python3 tools/activity_check.py` | The charts by mouse, touch and keyboard |

The browser checks need Python with Playwright and Pillow, and some expect real counts in `data/`:

```bash
python3 -m pip install playwright pillow
python3 -m playwright install chromium
```

## Deployment

The site runs as a Cloudflare Worker with static assets and a D1 database. For your own copy, create a database with `npx wrangler d1 create marginss-usage`, then change the name, routes, database ID and public key in `wrangler.jsonc`. The domain is also set in `deploy/worker.mjs`, `deploy/snapshot.mjs` and `tools/site.mjs`.

```bash
npx wrangler d1 execute marginss-usage --remote --file deploy/schema.sql
npm run site
npx wrangler deploy
```

The page works without the counts. [deploy/README.md](deploy/README.md) explains how to sync them.

## Security and privacy

- The site sets no cookies and has no visitor analytics of its own. The chosen theme stays in the browser.
- Fonts, scripts, images and videos come from the site itself.
- The public data is limited to daily and monthly totals and the time of the last update. Prompts, project names and session contents never leave the computer that counts them.
- Uploads are signed with Ed25519. The Worker holds only the public key and rejects anything that is unsigned, malformed or older than what it has.

## Licenses

The Geist font uses the SIL Open Font License 1.1. Icons come from Lucide, Phosphor Icons, Bootstrap Icons, Devicon, Simple Icons and Lobe Icons, and the buttons are adapted from coss ui. The license texts are in [`licenses/`](licenses/). Product names and logos belong to their respective owners.
