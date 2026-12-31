# Highline Ladakh

A first-person café-racer ride through the mountains, in the browser or as an Android app. Four routes, day, dusk and night, two-way traffic, and separate gas, brake and steering sliders.

**Play in the browser:** https://raw.githack.com/shauryaisai/highline-ladakh/77fe350fcb5e1bf77bbeaa4a219b3b409b464a8e/index.html (tap "Open the page" on the notice, no login needed)

**Android app:** download [Highline-Ladakh.apk](https://github.com/shauryaisai/highline-ladakh/raw/main/Highline-Ladakh.apk) (Android 8 or later). Android will ask you to allow installs from this source.

## Controls
| | Touch | Keyboard |
|---|---|---|
| Steer | left slider | A / D or arrow keys |
| Gas, brake | right sliders | W / S or arrow keys |
| Camera (rider, seat, chase), horn, lights, pause | top right buttons | C, H, L, P |

If it stutters, set Graphics to Low in Settings.

## Run it locally
No build step: `python3 -m http.server`, then open http://localhost:8000

`android/build.sh` builds the APK. It needs your own signing key, which must never be committed.

## Credits
- [three.js](https://threejs.org) r160, MIT licence
- Textures, skies and scans from [Poly Haven](https://polyhaven.com), CC0
- [Barlow](https://github.com/jpt/barlow) typeface, SIL Open Font Licence (`fonts/OFL.txt`)
