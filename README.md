# Folioglass website

The GitHub Pages site for [Folioglass](https://github.com/williankeller/folioglass), on its own
`gh-pages` branch so it isn't part of the extension. Plain HTML and CSS in the Selfprint style,
with the extension's fonts.

The screenshots and the demo video are rendered from Folioglass's made-up test fixtures, never a
real account. To refresh them, from a checkout of `main`:

```bash
npm run screenshots -- ../folioglass-pages/assets/shots
npm run demo -- ../folioglass-pages/assets      # needs ffmpeg
```
