# Portfolio

Plain HTML, CSS and JavaScript: open `index.html` straight from disk.
`npm run check` measures the layout in headless Chromium against Figma.

## How to add a case screen

1. **Files.** Put the screens in `assets/cases/<case-slug>/`, numbered in slide
   order, each as a 1x, a 2x and a full-size WebP (quality ~85):

   | 1x (`01.webp`) | 2x (`01@2x.webp`) | full (`01@full.webp`)    |
   |----------------|-------------------|--------------------------|
   | 1200 × 675     | 2400 × 1350       | 1920 × 1080 (the export) |

   Every slide is 16:9, one size for all cases. Export the screen at
   1920 × 1080; the 2x may be scaled up from it. Other sizes are cropped to
   the box (`object-fit: cover`).

2. **Markup.** In `index.html`, inside the slide's `<div class="placeholder">`,
   replace the icon and label spans with the image. Width and height are the 1x
   size (`1200`/`675`), so nothing jumps while it loads:

   ```html
   <article class="slide">
     <div class="placeholder">
       <img src="assets/cases/creative-vision/02.webp"
            srcset="assets/cases/creative-vision/02.webp 1x, assets/cases/creative-vision/02@2x.webp 2x"
            width="1200" height="675" alt="Short caption describing what this screen shows."
            loading="lazy" decoding="async" draggable="false">
     </div>
     <p class="caption"><span class="eyebrow">Screen 02</span><span class="caption-text">Short caption describing what this screen shows.</span></p>
   </article>
   ```

3. **Caption.** The text goes in `.caption-text` under the image, and the same
   text goes in the image's `alt`. `.eyebrow` is the screen number.

4. **Big lightbox image.** A click on the active slide opens it in the
   lightbox, which shows the file named in `data-full` on the `<img>` (the
   1920 × 1080 `@full` file), or the 2x file when there is none:

   ```html
   <img src="assets/cases/creative-vision/02.webp"
        srcset="assets/cases/creative-vision/02.webp 1x, assets/cases/creative-vision/02@2x.webp 2x"
        data-full="assets/cases/creative-vision/02@full.webp"
        width="1200" height="675" alt="…" loading="lazy" decoding="async" draggable="false">
   ```

   It loads only in the lightbox (and when a neighbouring slide is open there).
   The lightbox shows it as large as the window allows, never above its own 100%. A
   `<video>` in the box works the same way and plays there muted, on a loop.

5. **Video slide.** Put a `<video>` in the box instead of the image and mark the
   slide with `data-video`. Export **1920 × 1080, MP4 (H.264), no sound**, 10–15 s,
   with a first frame as `NN-poster.jpg`:

   ```html
   <article class="slide" data-video>
     <div class="placeholder">
       <video src="assets/cases/creative-space/flow.mp4" poster="assets/cases/creative-space/flow-poster.webp"
              width="1200" height="675" muted loop playsinline preload="metadata" disablepictureinpicture aria-label="…"></video>
       <span class="video-badge" aria-hidden="true"><svg viewBox="0 0 24 24" fill="currentColor"><rect x="3" y="6.5" width="12" height="11" rx="2.8"/><path d="M16.9 10.6l3.4-2.3v7.4l-3.4-2.3z" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/></svg></span>
     </div>
     <p class="caption">…</p>
   </article>
   ```

   It has no controls: it plays while its slide is in place and on screen, the
   middle opens it in the lightbox, the left and right edge bands step to the
   neighbours, Space pauses and plays.
   A video of another aspect shows whole in the box, on the box colour
   (`object-fit: contain`).
   Full-size sources (PNG screens, raw video) live in `design-source/`, which is
   not committed or deployed.

6. **Dark / light compare slide.** Two exports of the same screen, `NN-dark`
   and `NN-light` (each as 1x, 2x and `@full`), in one box: mark the slide
   `data-compare` and copy the markup of a Creative Space compare slide in
   `index.html` (the dark `<img>`, the `.compare-light` layer with the light one,
   the two labels and the `.compare-divider` with its handle). The light screen
   shows right of the divider; the handle drags and takes ←/→, Home and End.
   The dark `<img>` carries the alt text, the light one `alt=""`.

7. **New slide.** Copy a whole `<article class="slide">`. The dots under the
   carousel are built from the slides by `main.js`, so there is nothing else to
   add. A slide without an image keeps the placeholder spans.

## Live preview (demo mode)

The Creative Space live preview is hidden for now; its code and
`assets/demo/creative-space/` stay. To turn it back on, add
`data-demo="assets/demo/creative-space/index.html"` to the case in `index.html`
and uncomment its "Live preview" slide at the end of the carousel.
