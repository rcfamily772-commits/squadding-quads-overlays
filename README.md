# Squadding Quads

The Squadding Quads homepage is a static website. This branch is independent of the tools and downloads published from `main`. Keep the branches separate. Do not merge this deployment branch into `main`.

## Cloudflare Pages

| Setting | Value |
| --- | --- |
| Production branch | `sq-website` |
| Framework preset | None |
| Build command | `exit 0` |
| Build output directory | `dist` |
| Root directory | Repository root |
| Preview branches | None |

Enable automatic production deployments to publish changes to this branch. Disabling preview builds keeps updates to the existing tools site separate.

## Editing

Edit `dist/index.html` for videos, tool links and written reviews. The layout is in `dist/style.css`, the gallery, navigation and filters are in `dist/site.js`, and photos and fonts are in `dist/assets/`. No package installation or build step is needed. For a local preview, run `python3 -m http.server 8080 --directory dist`.

Photos and branding belong to Squadding Quads. The Inter and Barlow Condensed font licences are in `dist/assets/`.
