# Until You're Home ♡

A private five-scene Next.js story using local Canvas glyph rendering. Existing photos, music, final letter, hug and replay are preserved. No APIs, analytics, database, environment variables or external image services are required.

## Run

Use Node.js 22 LTS or newer.

```sh
npm ci
npm run dev
npm run typecheck
npm run lint
npm run build
npm start
```

Open http://localhost:3000. Stop development before production building so the two processes do not write the same generated `.next` cache.

## Three independent sources

- `public/images/eyes.jpg`: Scene 2 only.
- `public/images/wife1.jpg`: Scene 4 ASCII source, used COMPLETE, with its original composition and proportions. No additional crop, face camera, silhouette cutout or automatic zoom is applied.
- `public/images/wife.jpg`: Scene 5's complete original photo and its character-to-photo transition.
- `public/audio/music.mp3`: optional supplied music. It starts only on a valid user gesture, fades softly, and continues between scenes and replay. Missing audio silently leaves the story functional.

All source files are left byte-for-byte unchanged. The supplied wife1.jpg contains PNG data; browsers decode its actual image format without converting or overwriting it. Its native dimensions are 1206 × 1152. Canvas respects the decoded orientation and contains the entire image in the viewport. Black space is retained where the source and viewport aspect ratios differ; the image is never stretched to eliminate it.

Change paths, messages, colors, timings and density in `src/config/story.ts`. New photographs require recalibrating their independent eyelid and hair maps in `src/config/face.ts`. Scene 2 and Scene 4 never share normalized eye coordinates.

## Sequence and rendering

1. A growing, blooming 3D glyph rose, with the existing petals, colors, leaves, stem and motions.
2. ASCII eyes sampled exclusively from eyes.jpg, with source-texture eyelid occlusion.
3. The code heart, visible hold instruction, 3-second hold, progress ring and accessible alternative.
4. A photographic ASCII rendering of the entire supplied wife1.jpg. Only eyes and actual hair regions animate; cached glyphs keep the rest of the face stable.
5. A registered character-camera transition into the complete uncropped wife.jpg, then the existing complete letter, floating petals, hug and replay.

Artwork advances only with user input. The heart's completed hold initiates its transition. The reduced-motion version preserves the complete artwork and interactions without decorative motion.

`src/lib/image-detail.ts` calculates native-resolution perceptual luminance, restrained local contrast and Sobel direction/magnitude without global thresholds or aggressive gamma lifting. `src/lib/ascii-engine.ts` measures 70 suitable monospace glyph patterns in an offscreen atlas. The complete atlas is rasterized before one pixel read, avoiding per-glyph GPU synchronization. Each cell samples a 4 × 6 image patch. At structured edges it compares that patch with rasterized glyph patterns, rather than imposing hand-drawn contour symbols. Coverage and independent glyph opacity are solved together to avoid double-darkening. There is no photographic background layer or visible source-pixel draw in Scenes 1–4. Facial glyphs are white/grayscale; pink remains in the heart and rose.

The mobile default is 220 columns, with a lower density fallback under measured load. Development comparisons include 150, 180, 220, 260, 300 and 350 columns. Source image sampling is native resolution for wife1 and eyes; Retina canvas resolution is capped at DPR 3. Direct typed-array Sobel sampling avoids repeated clamping-helper calls on Safari. Cached glyph atlases and a stable-region glyph layer reduce per-frame work. Only the current engine runs, hidden tabs pause, and ResizeObserver/visualViewport changes recompute the contain layout and grid.

Blinking waits 6–8 seconds after formation, uses 7–12 second normal intervals, about 200/80/300ms close/hold/reopen phases, and occasional slow blinks every 20–30 seconds. The source pupil stays fixed while independently calibrated upper/lower curves occlude it with neighboring skin and transported original lashes. No eyebrow deformation, generic eye drawing, black rectangles or whole-image scaling is used. Hair masks protect the face and roots, with a low-frequency breeze along visible strands.

## Rose fitting and final-image registration

`src/lib/rose-engine.ts` bounds both petal endpoint surfaces and every independent growth interpolation. Tight spatial boxes conservatively include maximum breathing, sway, petal flutter and leaf movement; their corners are projected across the full rotation interval. The fitted envelope includes an interpolation buffer and glyph footprint padding. A single stable scale/offset is fitted to 9% top, 7% bottom and 6% side margins within the safe-area-aware canvas. It is not fitted only to a closed bud, and CSS does not conceal oversized geometry. Release characters also disperse inside the safe rectangle.

`node scripts/register-portrait.mjs` measures the actual relationship between wife1 and wife and writes a private diagnostic. For the supplied pair, normalized cross-correlation is approximately 0.991, with the wife1 frame mapping to `{x:0.0984375,y:0.00469484,width:0.90625,height:0.65026978}` in wife.jpg. This mapping is exclusively used for Scene 5's aligned zoom-out; it never crops Scene 4. Re-run registration when replacing sources. For an unrelated pose, use a character dissolution instead of assuming alignment.

## GitHub and Vercel

Personal photos and music are ignored by Git by default. Choose your publishing approach deliberately:

- For a private local deployment, run `npx vercel` from this directory after signing in, verify that your personal assets are included in the deployment, and follow the preview link.
- For GitHub-based deployment, create a **private** repository, run `git init`, `git add .`, `git commit -m "Build our story"`, add your repository remote and push. If you want the actual images in the build, explicitly include them using `git add -f public/images/eyes.jpg public/images/wife1.jpg public/images/wife.jpg` (and authorized music if used). Otherwise the deployed site will display its placeholders. A private repository does not make the hosted site private.
- Import the repository in Vercel. Choose the detected Next.js preset. Build command: `npm run build`; leave output directory at its default. No environment variables are required.
- Inspect the preview on a real iPhone/Android and WhatsApp in-app browser, then publish when ready. This project does not deploy or publish automatically.

## Privacy and access protection

`noindex, nofollow` metadata requests that cooperative search engines exclude the page. **It does not prevent direct public access or protect image URLs.** Anyone who can load the site can save its images. Do not publish intimate/private media on an unprotected public deployment.

Before adding personal photographs to a hosted build, review Vercel's current Deployment Protection settings and available authentication/access options for your plan. Enable protection for the intended deployment and verify access in a signed-out browser. Restrict repository access too. Exact features and plan availability can change; check your Vercel dashboard. This project has no custom authentication backend.

No photographs leave the browser for processing; the hosting provider still serves files and may maintain ordinary hosting access logs. There are no third-party runtime requests or analytics added by this app.

## Private visual validation

```sh
npx playwright install chromium
node --experimental-strip-types scripts/calibrate-face.mjs
npm run test:e2e -- --workers=1
```

Current source, comparison and density artifacts are written under the Git-ignored `test-results/accuracy/` directory, never to public/ or an app route. They include the complete wife1 source, its ASCII reconstruction at six densities, the previous rendering when available, open/half/closed eyes, hair motion, source/ASCII side-by-side comparisons, measured luminance correlations, a silent recording and rose snapshots at multiple bloom/rotation/sway phases. `tests/precision.spec.ts` verifies the wife1 request, complete contain layout, source media hashes, palette size, heart touch/reset, photo isolation, final source, letter, hug, replay and audio continuity. Viewport checks cover the requested phones, landscape and desktop. Rose checks inspect projected animated bounds and independently scan the actual painted canvas pixels against the safe rectangle, including formation, bloom, rotation, sway and release.

WebKit examples:

```sh
npx playwright install webkit
PLAYWRIGHT_WEBKIT=1 npm run test:e2e -- --grep 'complete wife1|selected browser'
```

For production smoke checks after building, set `PLAYWRIGHT_PRODUCTION=1` and select the responsive or existing scene regression checks. Development-only density/timeline calibration events are absent from production wiring. Image comparisons contain personal media and must remain private.

These are browser emulation checks, not physical iPhone Safari or WhatsApp testing. Motion is procedural, not recovered video, and the ASCII medium has a smaller luminance gamut than a solid photograph. Density balances resemblance against identifiable glyphs and rendering cost. Real-device frame rate, Safari toolbar behavior and in-app audio should still be checked before sharing.
