# VTracer vectorization benchmark (B4)

Headless Chrome 155.0.0.0, production bundle, real worker + WASM. 115 (layer, preset) records = 23 layers x 5 presets, 3 timed runs each. Cold first call (worker start + WASM init, wall): 142.0 ms; warm repeat: 44.8 ms.

Metrics: **psnrDb** = RGBA PSNR over pixels with reference alpha > 0 (spec metric); **colorPsnr** = RGB PSNR over pixels both masks call opaque (colour-only); **IoU** = alpha mask IoU at threshold 128. Cells are median (min / max) across the layers of that group.

## Per preset (all 23 layers)

| preset | ms (in-worker) | wall ms | paths | bytes | psnrDb | colorPsnr dB | IoU |
|---|---|---|---|---|---|---|---|
| logo | 65.3 (17.9 / 281.5) | 95.4 (25.1 / 316.0) | 11 (1 / 544) | 5574 (115 / 197657) | 18.96 (12.45 / 47.89) | 27.85 (15.62 / 48.50) | 0.9812 (0.8025 / 1.0000) |
| flat | 68.7 (17.3 / 154.2) | 92.5 (24.8 / 180.8) | 7 (1 / 95) | 1275 (50 / 11596) | 18.35 (12.02 / 47.91) | 26.76 (14.51 / 48.50) | 0.9826 (0.5988 / 1.0000) |
| pixel | 85.0 (22.3 / 1013.7) | 120.4 (31.4 / 1199.4) | 1727 (249 / 35479) | 96302 (15586 / 2305223) | 19.36 (10.97 / 50.48) | 45.56 (18.35 / 49.90) | 1.0000 (0.9290 / 1.0000) |
| detailed | 71.3 (18.9 / 810.4) | 97.3 (27.5 / 864.4) | 48 (1 / 2582) | 17452 (115 / 675502) | 19.37 (12.47 / 48.76) | 31.55 (17.23 / 48.50) | 0.9808 (0.8044 / 1.0000) |
| photo | 71.1 (18.1 / 640.9) | 95.8 (26.2 / 672.5) | 8 (1 / 177) | 2561 (213 / 88139) | 19.25 (11.89 / 42.79) | 25.95 (11.41 / 48.50) | 0.9713 (0.2318 / 1.0000) |

Totals over all 23 layers (sum of per-layer median ms; sum of bytes; sum of paths):

| preset | total ms | total bytes | total paths |
|---|---|---|---|
| logo | 1789.0 | 704628 | 1823 |
| flat | 1422.1 | 53445 | 385 |
| pixel | 4422.9 | 8223774 | 131895 |
| detailed | 3293.6 | 2365948 | 7730 |
| photo | 2741.5 | 287751 | 469 |

## Per demo totals

| demo | preset | layers | total ms | total bytes | total paths | median psnrDb | median colorPsnr | median IoU |
|---|---|---|---|---|---|---|---|---|
| product-ad | logo | 6 | 626.2 | 228750 | 562 | 15.25 | 28.70 | 0.9534 |
| product-ad | flat | 6 | 543.3 | 14953 | 110 | 15.03 | 26.03 | 0.9544 |
| product-ad | pixel | 6 | 1720.5 | 3181632 | 47026 | 14.89 | 40.32 | 0.9879 |
| product-ad | detailed | 6 | 1184.8 | 821685 | 2285 | 15.24 | 34.86 | 0.9504 |
| product-ad | photo | 6 | 973.7 | 86249 | 147 | 15.03 | 29.96 | 0.9200 |
| character | logo | 11 | 268.9 | 62419 | 141 | 19.17 | 25.34 | 0.9790 |
| character | flat | 11 | 239.4 | 9023 | 82 | 19.52 | 26.76 | 0.9764 |
| character | pixel | 11 | 431.4 | 820341 | 14555 | 19.86 | 45.60 | 1.0000 |
| character | detailed | 11 | 308.1 | 125359 | 448 | 19.33 | 27.57 | 0.9765 |
| character | photo | 11 | 292.5 | 19463 | 74 | 18.80 | 23.63 | 0.9536 |
| retro-scene | logo | 6 | 893.9 | 413459 | 1120 | 21.57 | 29.80 | 0.9940 |
| retro-scene | flat | 6 | 639.4 | 29469 | 193 | 19.70 | 26.19 | 0.9945 |
| retro-scene | pixel | 6 | 2271.0 | 4221801 | 70314 | 21.13 | 43.97 | 1.0000 |
| retro-scene | detailed | 6 | 1800.7 | 1418904 | 4997 | 21.76 | 34.21 | 0.9920 |
| retro-scene | photo | 6 | 1475.3 | 182039 | 248 | 21.24 | 27.01 | 0.9883 |

## Layer types and default preset

| type | layers | preset | median bytes | median paths | median ms | median psnrDb | median colorPsnr | median IoU |
|---|---|---|---|---|---|---|---|---|
| photo-gradient | 3 | logo | 1168 | 1 | 102.1 | 16.87 | 18.93 | 0.9860 |
| photo-gradient | 3 | flat | 289 | 1 | 103.0 | 16.87 | 16.21 | 0.9888 |
| photo-gradient | 3 | pixel | 491189 | 5521 | 414.7 | 19.60 | 31.51 | 1.0000 |
| photo-gradient | 3 | detailed | 208505 | 321 | 346.7 | 19.60 | 27.62 | 0.9814 |
| photo-gradient | 3 | photo | 21249 | 17 | 270.2 | 19.51 | 23.44 | 0.9811 |
| flat-vector | 12 | logo | 4747 | 10 | 24.0 | 18.80 | 26.06 | 0.9742 |
| flat-vector | 12 | flat | 715 | 6 | 21.8 | 18.94 | 27.48 | 0.9762 |
| flat-vector | 12 | pixel | 72814 | 1278 | 41.7 | 19.43 | 45.58 | 1.0000 |
| flat-vector | 12 | detailed | 11342 | 39 | 27.0 | 18.84 | 28.27 | 0.9661 |
| flat-vector | 12 | photo | 1743 | 6 | 25.8 | 18.24 | 23.78 | 0.9529 |
| text | 2 | logo | 12644 | 37 | 74.9 | 13.30 | 34.71 | 0.8880 |
| text | 2 | flat | 1933 | 17 | 74.5 | 12.60 | 31.19 | 0.7866 |
| text | 2 | pixel | 59249 | 1008 | 86.9 | 12.23 | 49.14 | 0.9879 |
| text | 2 | detailed | 15518 | 55 | 79.2 | 13.31 | 40.32 | 0.8882 |
| text | 2 | photo | 3514 | 11 | 79.2 | 12.11 | 29.67 | 0.5514 |
| pixel-art | 6 | logo | 27652 | 68 | 114.8 | 21.57 | 29.80 | 0.9940 |
| pixel-art | 6 | flat | 3961 | 22 | 108.4 | 19.70 | 26.19 | 0.9945 |
| pixel-art | 6 | pixel | 334063 | 5371 | 190.1 | 21.13 | 43.97 | 1.0000 |
| pixel-art | 6 | detailed | 95775 | 328 | 165.2 | 21.76 | 34.21 | 0.9920 |
| pixel-art | 6 | photo | 10832 | 17 | 145.0 | 21.24 | 27.01 | 0.9883 |

| type | default pick (budget 20 KB, max median colour PSNR) | its median colour PSNR / IoU / bytes | spec-PSNR pick (budget 20 KB, max median RGBA psnrDb) | its median psnrDb / bytes | unconstrained best colour | its bytes |
|---|---|---|---|---|---|---|
| photo-gradient | **logo** | 18.93 / 0.9860 / 1168 | flat | 16.87 / 289 | pixel | 491189 |
| flat-vector | **detailed** | 28.27 / 0.9661 / 11342 | flat | 18.94 / 715 | pixel | 72814 |
| text | **detailed** | 40.32 / 0.8882 / 15518 | detailed | 13.31 / 15518 | pixel | 59249 |
| pixel-art | **photo** | 27.01 / 0.9883 / 10832 | photo | 21.24 / 10832 | pixel | 334063 |

## Per layer (ms = median of runs; psnrDb / colorPsnr / IoU / bytes)

| demo | layer | type | logo | flat | pixel | detailed | photo |
|---|---|---|---|---|---|---|---|
| product-ad | Background (1152x864) | photo-gradient | 102 ms; 16.87 / 15.62 / 1.000 / 174 B | 103 ms; 16.87 / 15.62 / 1.000 / 51 B | 415 ms; 19.60 / 18.35 / 1.000 / 491189 B | 347 ms; 19.60 / 18.35 / 1.000 / 208505 B | 270 ms; 19.51 / 18.26 / 1.000 / 21249 B |
| product-ad | Accent shapes (1152x864) | flat-vector | 85 ms; 13.71 / 35.85 / 0.933 / 4464 B | 85 ms; 13.71 / 35.85 / 0.934 / 1283 B | 153 ms; 13.35 / 38.91 / 0.944 / 220391 B | 117 ms; 13.72 / 36.93 / 0.929 / 23927 B | 113 ms; 13.70 / 36.48 / 0.932 / 1917 B |
| product-ad | Contact shadow (1152x864) | photo-gradient | 65 ms; 16.36 / 38.13 / 0.911 / 1168 B | 74 ms; 16.35 / 38.13 / 0.914 / 289 B | 92 ms; 16.29 / 41.72 / 0.929 / 46331 B | 80 ms; 16.33 / 40.70 / 0.903 / 8417 B | 76 ms; 16.35 / 38.13 / 0.908 / 542 B |
| product-ad | Product (1152x864) | photo-gradient | 224 ms; 18.96 / 18.93 / 0.986 / 197657 B | 133 ms; 17.08 / 16.21 / 0.989 / 9464 B | 887 ms; 21.72 / 31.51 / 1.000 / 2305223 B | 483 ms; 21.87 / 27.62 / 0.981 / 549801 B | 357 ms; 20.86 / 23.44 / 0.981 / 55513 B |
| product-ad | Headline text (1152x864) | text | 79 ms; 12.45 / 47.87 / 0.973 / 11650 B | 78 ms; 12.02 / 47.87 / 0.974 / 2015 B | 89 ms; 10.97 / 48.62 / 1.000 / 32483 B | 87 ms; 12.47 / 47.86 / 0.972 / 13370 B | 87 ms; 11.89 / 47.93 / 0.871 / 5854 B |
| product-ad | Subline text (1152x864) | text | 71 ms; 14.14 / 21.55 / 0.802 / 13637 B | 71 ms; 13.17 / 14.51 / 0.599 / 1851 B | 85 ms; 13.49 / 49.66 / 0.976 / 86015 B | 71 ms; 14.15 / 32.78 / 0.804 / 17665 B | 71 ms; 12.32 / 11.41 / 0.232 / 1174 B |
| character | Background (426x640) | flat-vector | 29 ms; 46.39 / 48.50 / 1.000 / 115 B | 30 ms; 46.39 / 48.50 / 1.000 / 50 B | 55 ms; 46.45 / 48.64 / 1.000 / 61006 B | 48 ms; 46.39 / 48.50 / 1.000 / 115 B | 46 ms; 42.79 / 48.50 / 1.000 / 339 B |
| character | Legs and Footwear (Both) (426x640) | flat-vector | 24 ms; 21.52 / 34.68 / 0.981 / 5574 B | 22 ms; 21.57 / 34.23 / 0.983 / 685 B | 43 ms; 21.67 / 45.30 / 1.000 / 79356 B | 30 ms; 21.31 / 35.32 / 0.977 / 15329 B | 28 ms; 20.97 / 32.40 / 0.967 / 1667 B |
| character | Bottomwear (426x640) | flat-vector | 20 ms; 18.22 / 25.15 / 0.979 / 3692 B | 19 ms; 18.35 / 28.20 / 0.986 / 531 B | 26 ms; 18.38 / 45.35 / 1.000 / 30023 B | 22 ms; 18.34 / 28.96 / 0.981 / 6773 B | 22 ms; 17.68 / 21.37 / 0.954 / 1215 B |
| character | Arms and Hands (426x640) | flat-vector | 27 ms; 17.88 / 19.37 / 0.946 / 17882 B | 22 ms; 17.92 / 19.80 / 0.944 / 2041 B | 58 ms; 19.00 / 48.02 / 1.000 / 175020 B | 36 ms; 17.71 / 19.29 / 0.940 / 28303 B | 30 ms; 16.79 / 16.25 / 0.931 / 4591 B |
| character | Held Parcel Box (426x640) | flat-vector | 21 ms; 18.43 / 22.44 / 0.968 / 5084 B | 21 ms; 18.34 / 21.78 / 0.973 / 1275 B | 38 ms; 18.88 / 45.60 / 1.000 / 66272 B | 26 ms; 17.50 / 19.95 / 0.956 / 10929 B | 28 ms; 17.00 / 16.79 / 0.950 / 3159 B |
| character | Topwear (426x640) | flat-vector | 28 ms; 20.56 / 25.34 / 0.982 / 7364 B | 24 ms; 20.96 / 26.76 / 0.988 / 1155 B | 43 ms; 21.66 / 45.49 / 1.000 / 97283 B | 29 ms; 20.75 / 25.85 / 0.985 / 17452 B | 25 ms; 20.05 / 23.93 / 0.978 / 2609 B |
| character | Satchel Strap (426x640) | flat-vector | 32 ms; 19.17 / 26.78 / 0.947 / 12296 B | 21 ms; 19.52 / 26.05 / 0.961 / 1467 B | 48 ms; 19.86 / 46.07 / 1.000 / 120407 B | 28 ms; 19.33 / 27.57 / 0.953 / 19248 B | 26 ms; 18.80 / 23.63 / 0.941 / 2561 B |
| character | Head (Source Base) (426x640) | flat-vector | 24 ms; 20.27 / 23.81 / 0.979 / 5030 B | 22 ms; 19.77 / 23.27 / 0.976 / 745 B | 40 ms; 23.71 / 49.90 / 1.000 / 96302 B | 25 ms; 20.14 / 23.61 / 0.981 / 11142 B | 25 ms; 19.85 / 22.71 / 0.977 / 1818 B |
| character | Antenna (426x640) | flat-vector | 18 ms; 16.43 / 18.45 / 0.878 / 865 B | 17 ms; 16.41 / 19.46 / 0.856 / 230 B | 22 ms; 17.08 / 47.48 / 1.000 / 22748 B | 19 ms; 16.48 / 17.23 / 0.895 / 2522 B | 18 ms; 16.07 / 17.68 / 0.798 / 267 B |
| character | Eyewear (Visor Band) (426x640) | flat-vector | 22 ms; 21.07 / 29.73 / 0.988 / 4030 B | 21 ms; 21.19 / 28.90 / 0.994 / 662 B | 36 ms; 21.49 / 45.56 / 1.000 / 56338 B | 25 ms; 21.07 / 29.58 / 0.989 / 11541 B | 26 ms; 20.43 / 26.33 / 0.979 / 1024 B |
| character | Eyes (426x640) | flat-vector | 24 ms; 15.74 / 36.07 / 0.969 / 487 B | 20 ms; 15.60 / 36.08 / 0.976 / 182 B | 23 ms; 15.03 / 45.25 / 1.000 / 15586 B | 20 ms; 15.71 / 38.51 / 0.942 / 2005 B | 18 ms; 15.65 / 36.19 / 0.952 / 213 B |
| retro-scene | Background (1280x720) | pixel-art | 128 ms; 47.89 / 46.64 / 1.000 / 1715 B | 129 ms; 47.91 / 46.66 / 1.000 / 418 B | 148 ms; 50.48 / 49.23 / 1.000 / 51840 B | 146 ms; 48.76 / 47.51 / 1.000 / 13314 B | 148 ms; 28.05 / 26.80 / 1.000 / 2248 B |
| retro-scene | Far (1280x720) | pixel-art | 101 ms; 20.26 / 29.60 / 0.994 / 17300 B | 99 ms; 20.04 / 29.59 / 0.995 / 2744 B | 233 ms; 19.32 / 31.52 / 1.000 / 398276 B | 185 ms; 20.36 / 31.55 / 0.993 / 130837 B | 142 ms; 20.00 / 29.83 / 0.989 / 9655 B |
| retro-scene | Midground (1280x720) | pixel-art | 282 ms; 24.33 / 27.85 / 0.994 / 178946 B | 154 ms; 22.32 / 22.79 / 0.995 / 11596 B | 1014 ms; 25.54 / 41.99 / 1.000 / 1989271 B | 810 ms; 25.10 / 35.61 / 0.992 / 675502 B | 641 ms; 23.16 / 25.95 / 0.988 / 88139 B |
| retro-scene | Terrain (1280x720) | pixel-art | 203 ms; 22.87 / 30.00 / 0.998 / 164439 B | 118 ms; 19.35 / 19.67 / 0.998 / 7388 B | 661 ms; 22.90 / 33.25 / 1.000 / 1408637 B | 493 ms; 23.16 / 32.80 / 0.998 / 520184 B | 383 ms; 22.49 / 27.22 / 0.997 / 61575 B |
| retro-scene | Actors (1280x720) | pixel-art | 101 ms; 16.36 / 20.72 / 0.982 / 38003 B | 69 ms; 16.26 / 18.21 / 0.983 / 5177 B | 124 ms; 16.50 / 49.67 / 1.000 / 269849 B | 89 ms; 16.39 / 22.25 / 0.979 / 60712 B | 78 ms; 16.18 / 16.65 / 0.971 / 12008 B |
| retro-scene | Foreground (1280x720) | pixel-art | 79 ms; 19.37 / 43.53 / 0.986 / 13056 B | 71 ms; 19.29 / 43.38 / 0.982 / 2146 B | 92 ms; 19.36 / 45.95 / 1.000 / 103928 B | 78 ms; 19.37 / 43.89 / 0.986 / 18355 B | 84 ms; 19.25 / 43.39 / 0.973 / 8414 B |

Generated by bench/summarize-vectorize.mjs from bench/results/vectorize.raw.jsonl (run by bench/run-vectorize.mjs).
