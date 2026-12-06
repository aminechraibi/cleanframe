# CleanFrame — Image Metadata Analyzer, AI Provenance Estimator & Pixel-Level Privacy Cleaner

**CleanFrame** is a fast, 100% local, browser-based **image metadata analyzer and EXIF/XMP/IPTC/C2PA cleaner** for **PNG, JPEG, and WebP** files. Inspect hidden camera telemetry, GPS coordinates, software signatures, and AI-generation parameters—then rebuild images pixel-by-pixel into clean buffers with zero embedded metadata, optional modular signal processing, and binary verification.

---

## Key Features

- **Deep Metadata & Container Inspection**: Parses **EXIF**, **GPS coordinates**, **XMP**, **IPTC**, **ICC color profiles**, **C2PA Content Credentials**, **PNG ancillary chunks** (`tEXt`, `zTXt`, `iTXt`, `eXIf`, `pHYs`, `tIME`), **JPEG APP/COM segments**, and **WebP RIFF chunks** (`EXIF`, `XMP `, `ICCP`).
- **AI-Generation Parameter Extraction & Estimator**: Detects embedded generation metadata from **Stable Diffusion / Automatic1111**, **ComfyUI**, **Midjourney**, **DALL·E / OpenAI**, **Adobe Firefly**, and **C2PA assertions**, computing an evidence-backed AI likelihood score.
- **Pixel-by-Pixel Reconstruction & Metadata Stripping**: Rebuilds images into fresh RGBA buffers—baking EXIF orientation upright, preserving alpha transparency (or flattening cleanly for JPEG), and stripping metadata completely or selectively.
- **Modular Processing Pipeline (Web Worker + OpenCV.js / TypedArray)**:
  - **Strict Lossless Mode**: Locks PNG output and bypasses pixel transforms for bit-exact preservation (`PSNR = ∞`, `SSIM = 1.0000`).
  - **Subpixel Geometric Transformations**: Micro-shift, micro-rotation, and micro-scale via Catmull-Rom Bicubic / OpenCV affine warp preserving exact image dimensions.
  - **DCT-Based Frequency Perturbations**: 8×8 luminance DCT mid-frequency AC perturbations with edge attenuation.
  - **Low-Amplitude Seeded Noise & Adaptive Edge-Aware Dithering**: Deterministic PRNG micro-noise and 4×4 Bayer dithering masked away from logos, vector strokes, and Arabic calligraphy/diacritics.
  - **Automatic Compatibility & Redundancy Detection**: Flags conflicting settings (such as Strict Lossless + lossy output or overlapping noise/dithering) with one-click fixes.
- **Local Robustness & Fidelity Diagnostics**: Computes **SSIM**, **PSNR**, **64-bit pHash** & **64-bit dHash** Hamming distances, pixel diff heatmaps, and 16× amplified forensic diffs locally for evaluation.
- **Social Media Sizes & Clipboard Workflow**: Drag-and-drop, file picker, or instant **`Ctrl+V` / Clipboard Paste**, plus one-click clean **Copy** and **Export** presets (Instagram Story/Portrait/Square, Facebook Post/Cover, X/Twitter, LinkedIn, YouTube, Custom dimensions) with Blur, Dominant Color, Custom Color, White, Dark, and Transparent backdrops.
- **Export Binary Verification**: Re-parses every exported file byte-for-byte to verify 0 unintended metadata tags remain before download.

---

## Privacy & Local Processing

CleanFrame runs **100% client-side in your browser** using Web Workers, Canvas APIs, and TypedArrays. Your images, prompts, EXIF GPS locations, and reconstructed exports are **never uploaded to any server**.

---

## Quick Start (Local Development)

### Prerequisites

- **Node.js 20+** (or **Bun**)

### Run Locally

```bash
git clone https://github.com/<your-username>/<your-repo>.git
cd <your-repo>
npm install
npm run dev
```

Open `http://localhost:3000` in your browser.

### Type Check & Production Build

```bash
npm run lint
npm run build
```

---

## Releasing & Publishing to GitHub Pages

CleanFrame includes automated GitHub Actions workflows in `.github/workflows/`:

1. **Enable GitHub Pages**:
   In your GitHub repository go to **Settings → Pages → Build and deployment → Source** and select **GitHub Actions**.
2. **Publish automatically on Push**:
   Every push to `main` (or `master`) builds the production bundle (automatically setting `VITE_BASE_PATH` for your repository URL) and deploys it to GitHub Pages via `.github/workflows/deploy-pages.yml`.
3. **Create a Release & Publish to GitHub Pages**:
   - **Option A — Tag Push**: Push a version tag (for example `git tag v1.0.0 && git push origin v1.0.0`). `.github/workflows/release.yml` runs type checks, builds the site, attaches downloadable `.zip` and `.tar.gz` static release bundles to a new **GitHub Release**, and publishes that release directly to **GitHub Pages**.
   - **Option B — Manual Dispatch or GitHub UI Release**: Run the **Release & Publish to GitHub Pages** workflow from the **Actions** tab with your desired tag (e.g., `v1.0.0`), or publish a release directly in GitHub's Releases UI to trigger deployment.

---

## Supported Formats & Search Keywords

- **Formats**: PNG metadata cleaner, JPEG EXIF stripper, WebP RIFF metadata inspector
- **Standards**: EXIF, GPS location tags, XMP, IPTC, ICC profiles, C2PA Content Credentials, PNG `tEXt`/`iTXt`/`zTXt`/`eXIf`
- **Diagnostics**: SSIM image quality, PSNR lossless check, pHash & dHash perceptual hash comparison

---

## ☕ Support

Found this useful? A coffee goes a long way ☕

<a href='https://ko-fi.com/P5P21ZQGK2' target='_blank'><img height='72' style='border:0px;height:72px;' src='https://storage.ko-fi.com/cdn/kofi6.png?v=6' border='0' alt='Buy Me a Coffee at ko-fi.com' /></a>
