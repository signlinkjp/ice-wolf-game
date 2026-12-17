import type { CapacitorConfig } from "@capacitor/cli";

/**
 * Capacitor configuration for the ICE WOLF iOS shell.
 *
 * `webDir` points at `www/`, the assembled app: the mode launcher + `2d/`
 * (GDevelop export) + `3d/` (Three.js ES modules and the hand-drawn assets).
 * `npm run build` makes `www3d/`, the GDevelop export makes `build2d/`, and
 * `node scripts/assemble.mjs` puts all three together into `www/`
 * (`scripts/ios/build-and-upload-testflight.sh` or `docs/ios-testflight-2d3d.yml`
 * do this in order). `npx cap sync ios` copies `www/` into `ios/App/App/public/`.
 *
 * There is no `server.url`: the game ships entirely offline inside the app
 * bundle, so the game never needs App Transport Security exceptions.
 */
const config: CapacitorConfig = {
  appId: "jp.signlink.IceWolf",
  appName: "ICE WOLF",
  webDir: "www",
  ios: {
    // The game draws edge to edge; any content inset would letterbox the canvas.
    contentInset: "never",
    // Same near-black as LaunchScreen / the splash art, so rotation and the
    // first WebView paint never flash white.
    backgroundColor: "#0A0F1A",
    scrollEnabled: false,
  },
};

export default config;
