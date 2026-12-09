#!/usr/bin/env node
/**
 * Copies the fonts dash-react ships (dist/fonts: Inter and Space Grotesk,
 * SIL OFL) to public/fonts.
 *
 * Why: src/index.css imports dash-react's dist/designSystem.css, whose
 * @font-face rules point at url(./fonts/…). The Tailwind CLI inlines that
 * file into public/tailwind.css without moving the fonts, so the url()s
 * resolve next to public/tailwind.css: public/fonts in development and
 * build/fonts in the packaged app (CRA copies public/ into build/).
 * public/fonts is ignored by git; this runs before every CSS build and
 * before `npm start`.
 */
const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "..");
const from = path.join(root, "node_modules/@trops/dash-react/dist/fonts");
const to = path.join(root, "public/fonts");

if (!fs.existsSync(from)) {
    console.warn(
        `copyDashReactFonts: ${from} is missing (dash-react older than 1.0.125?); the app falls back to system fonts.`
    );
    process.exit(0);
}
fs.rmSync(to, { recursive: true, force: true });
fs.cpSync(from, to, { recursive: true });
const n = fs.readdirSync(to).filter((f) => f.endsWith(".woff2")).length;
console.log(`copyDashReactFonts: ${n} font files → public/fonts`);
