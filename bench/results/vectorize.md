# VTracer vectorization benchmark (B4)

Headless Chrome 155.0.0.0, production bundle, real worker + WASM. 115 (layer, preset) records = 23 layers x 5 presets, 3 timed runs each. Cold first call (worker start + WASM init, wall): 115.4 ms; warm repeat: 37.9 ms.

Metrics: **psnrDb** = RGBA PSNR over pixels with reference alpha > 0 (spec metric); **colorPsnr** = RGB PSNR over pixels both masks call opaque (colour-only); **IoU** = alpha mask IoU at threshold 128. Cells are median (min / max) across the layers of that group.

## Per preset (all 23 layers)

| preset | ms (in-worker) | wall ms | paths | bytes | psnrDb | colorPsnr dB | IoU |
|---|---|---|---|---|---|---|---|
| logo | 66.4 (18.1 / 282.2) | 93.9 (25.8 / 316.1) | 11 (1 / 544) | 5574 (115 / 197657) | 18.96 (12.45 / 47.89) | 27.85 (15.62 / 48.50) | 0.9816 (0.8115 / 1.0000) |
| flat | 65.3 (18.0 / 160.2) | 91.5 (25.9 / 188.8) | 7 (1 / 95) | 1155 (50 / 11596) | 18.35 (12.02 / 47.91) | 26.76 (14.22 / 48.50) | 0.9829 (0.6042 / 1.0000) |
| pixel | 84.2 (21.6 / 1135.3) | 117.7 (31.6 / 1334.5) | 1727 (249 / 35479) | 96302 (15586 / 2305223) | 19.36 (10.97 / 50.48) | 45.56 (18.35 / 49.90) | 1.0000 (1.0000 / 1.0000) |
| detailed | 76.5 (18.8 / 858.3) | 106.1 (27.4 / 925.9) | 47 (1 / 2582) | 16909 (115 / 675502) | 19.37 (12.47 / 48.76) | 31.55 (17.23 / 48.50) | 0.9810 (0.8073 / 1.0000) |
| photo | 70.7 (18.2 / 634.4) | 98.5 (26.8 / 665.4) | 8 (1 / 177) | 2561 (213 / 88139) | 19.25 (11.89 / 42.79) | 25.95 (11.12 / 48.50) | 0.9726 (0.2310 / 1.0000) |

Totals over all 23 layers (sum of per-layer median ms; sum of bytes; sum of paths):

| preset | total ms | total bytes | total paths |
|---|---|---|---|
| logo | 1764.4 | 702919 | 1817 |
| flat | 1448.5 | 53153 | 382 |
| pixel | 4605.2 | 8187255 | 131439 |
| detailed | 3341.7 | 2357047 | 7716 |
| photo | 2753.8 | 287367 | 466 |

## Per demo totals

| demo | preset | layers | total ms | total bytes | total paths | median psnrDb | median colorPsnr | median IoU |
|---|---|---|---|---|---|---|---|---|
| product-ad | logo | 6 | 639.3 | 227056 | 556 | 15.24 | 28.55 | 0.9797 |
| product-ad | flat | 6 | 538.1 | 14665 | 107 | 14.85 | 26.00 | 0.9827 |
| product-ad | pixel | 6 | 1781.6 | 3145637 | 46579 | 14.88 | 40.38 | 1.0000 |
| product-ad | detailed | 6 | 1203.0 | 812935 | 2272 | 15.25 | 34.91 | 0.9767 |
| product-ad | photo | 6 | 1016.1 | 85718 | 144 | 14.82 | 29.93 | 0.9706 |
| character | logo | 11 | 258.8 | 62419 | 141 | 19.17 | 25.34 | 0.9790 |
| character | flat | 11 | 267.5 | 9023 | 82 | 19.52 | 26.76 | 0.9764 |
| character | pixel | 11 | 444.0 | 820341 | 14555 | 19.86 | 45.60 | 1.0000 |
| character | detailed | 11 | 311.7 | 125359 | 448 | 19.33 | 27.57 | 0.9765 |
| character | photo | 11 | 284.4 | 19463 | 74 | 18.80 | 23.63 | 0.9536 |
| retro-scene | logo | 6 | 866.3 | 413444 | 1120 | 21.57 | 29.80 | 0.9940 |
| retro-scene | flat | 6 | 642.9 | 29465 | 193 | 19.70 | 26.19 | 0.9945 |
| retro-scene | pixel | 6 | 2379.6 | 4221277 | 70305 | 21.13 | 43.97 | 1.0000 |
| retro-scene | detailed | 6 | 1827.0 | 1418753 | 4996 | 21.76 | 34.21 | 0.9920 |
| retro-scene | photo | 6 | 1453.3 | 182186 | 248 | 21.24 | 27.01 | 0.9883 |

## Layer types and default preset

| type | layers | preset | median bytes | median paths | median ms | median psnrDb | median colorPsnr | median IoU |
|---|---|---|---|---|---|---|---|---|
| photo-gradient | 3 | logo | 977 | 1 | 104.9 | 16.87 | 18.93 | 0.9860 |
| photo-gradient | 3 | flat | 262 | 1 | 105.8 | 16.87 | 16.21 | 0.9888 |
| photo-gradient | 3 | pixel | 491189 | 5521 | 425.5 | 19.60 | 31.51 | 1.0000 |
| photo-gradient | 3 | detailed | 208505 | 321 | 328.8 | 19.60 | 27.62 | 0.9814 |
| photo-gradient | 3 | photo | 21249 | 17 | 284.1 | 19.51 | 23.44 | 0.9811 |
| flat-vector | 12 | logo | 4530 | 9 | 24.2 | 18.80 | 26.06 | 0.9791 |
| flat-vector | 12 | flat | 715 | 5 | 22.5 | 18.94 | 27.48 | 0.9797 |
| flat-vector | 12 | pixel | 72814 | 1278 | 43.8 | 19.43 | 45.58 | 1.0000 |
| flat-vector | 12 | detailed | 11342 | 39 | 27.8 | 18.84 | 28.27 | 0.9787 |
| flat-vector | 12 | photo | 1595 | 5 | 25.7 | 18.24 | 23.78 | 0.9603 |
| text | 2 | logo | 12499 | 37 | 77.7 | 13.26 | 34.59 | 0.8925 |
| text | 2 | flat | 1932 | 17 | 73.2 | 12.58 | 31.05 | 0.7893 |
| text | 2 | pixel | 58025 | 986 | 89.0 | 12.21 | 49.06 | 1.0000 |
| text | 2 | detailed | 15140 | 53 | 84.6 | 13.28 | 40.42 | 0.8896 |
| text | 2 | photo | 3471 | 11 | 81.6 | 12.10 | 29.53 | 0.5510 |
| pixel-art | 6 | logo | 27652 | 68 | 117.1 | 21.57 | 29.80 | 0.9940 |
| pixel-art | 6 | flat | 3961 | 22 | 101.1 | 19.70 | 26.19 | 0.9945 |
| pixel-art | 6 | pixel | 334063 | 5371 | 190.8 | 21.13 | 43.97 | 1.0000 |
| pixel-art | 6 | detailed | 95775 | 328 | 163.0 | 21.76 | 34.21 | 0.9920 |
| pixel-art | 6 | photo | 10832 | 17 | 152.1 | 21.24 | 27.01 | 0.9883 |

| type | default pick (budget 20 KB, max median colour PSNR) | its median colour PSNR / IoU / bytes | spec-PSNR pick (budget 20 KB, max median RGBA psnrDb) | its median psnrDb / bytes | unconstrained best colour | its bytes |
|---|---|---|---|---|---|---|
| photo-gradient | **logo** | 18.93 / 0.9860 / 977 | flat | 16.87 / 262 | pixel | 491189 |
| flat-vector | **detailed** | 28.27 / 0.9787 / 11342 | flat | 18.94 / 715 | pixel | 72814 |
| text | **detailed** | 40.42 / 0.8896 / 15140 | detailed | 13.28 / 15140 | pixel | 58025 |
| pixel-art | **photo** | 27.01 / 0.9883 / 10832 | photo | 21.24 / 10832 | pixel | 334063 |

## Per layer (ms = median of runs; psnrDb / colorPsnr / IoU / bytes)

| demo | layer | type | logo | flat | pixel | detailed | photo |
|---|---|---|---|---|---|---|---|
| product-ad | Background (1152x864) | photo-gradient | 105 ms; 16.87 / 15.62 / 1.000 / 174 B | 106 ms; 16.87 / 15.62 / 1.000 / 51 B | 426 ms; 19.60 / 18.35 / 1.000 / 491189 B | 329 ms; 19.60 / 18.35 / 1.000 / 208505 B | 284 ms; 19.51 / 18.26 / 1.000 / 21249 B |
| product-ad | Accent shapes (1152x864) | flat-vector | 82 ms; 13.31 / 35.78 / 0.989 / 3251 B | 85 ms; 13.29 / 35.78 / 0.990 / 1024 B | 152 ms; 12.91 / 38.93 / 1.000 / 192665 B | 119 ms; 13.31 / 36.83 / 0.986 / 19417 B | 116 ms; 13.26 / 36.42 / 0.986 / 1523 B |
| product-ad | Contact shadow (1152x864) | photo-gradient | 66 ms; 16.40 / 38.12 / 0.967 / 977 B | 65 ms; 16.41 / 38.12 / 0.977 / 262 B | 85 ms; 16.31 / 41.83 / 1.000 / 40511 B | 77 ms; 16.41 / 38.59 / 0.972 / 4933 B | 80 ms; 16.38 / 38.13 / 0.960 / 491 B |
| product-ad | Product (1152x864) | photo-gradient | 231 ms; 18.96 / 18.93 / 0.986 / 197657 B | 135 ms; 17.08 / 16.21 / 0.989 / 9464 B | 941 ms; 21.72 / 31.51 / 1.000 / 2305223 B | 510 ms; 21.87 / 27.62 / 0.981 / 549801 B | 372 ms; 20.86 / 23.44 / 0.981 / 55513 B |
| product-ad | Headline text (1152x864) | text | 81 ms; 12.45 / 47.87 / 0.973 / 11650 B | 70 ms; 12.02 / 47.87 / 0.974 / 2015 B | 94 ms; 10.97 / 48.62 / 1.000 / 32483 B | 86 ms; 12.47 / 47.86 / 0.972 / 13370 B | 92 ms; 11.89 / 47.93 / 0.871 / 5854 B |
| product-ad | Subline text (1152x864) | text | 74 ms; 14.07 / 21.31 / 0.811 / 13347 B | 76 ms; 13.14 / 14.22 / 0.604 / 1849 B | 84 ms; 13.45 / 49.50 / 1.000 / 83566 B | 83 ms; 14.08 / 32.99 / 0.807 / 16909 B | 71 ms; 12.31 / 11.12 / 0.231 / 1088 B |
| character | Background (426x640) | flat-vector | 29 ms; 46.39 / 48.50 / 1.000 / 115 B | 40 ms; 46.39 / 48.50 / 1.000 / 50 B | 60 ms; 46.45 / 48.64 / 1.000 / 61006 B | 44 ms; 46.39 / 48.50 / 1.000 / 115 B | 45 ms; 42.79 / 48.50 / 1.000 / 339 B |
| character | Legs and Footwear (Both) (426x640) | flat-vector | 25 ms; 21.52 / 34.68 / 0.981 / 5574 B | 22 ms; 21.57 / 34.23 / 0.983 / 685 B | 45 ms; 21.67 / 45.30 / 1.000 / 79356 B | 41 ms; 21.31 / 35.32 / 0.977 / 15329 B | 28 ms; 20.97 / 32.40 / 0.967 / 1667 B |
| character | Bottomwear (426x640) | flat-vector | 21 ms; 18.22 / 25.15 / 0.979 / 3692 B | 19 ms; 18.35 / 28.20 / 0.986 / 531 B | 26 ms; 18.38 / 45.35 / 1.000 / 30023 B | 22 ms; 18.34 / 28.96 / 0.981 / 6773 B | 22 ms; 17.68 / 21.37 / 0.954 / 1215 B |
| character | Arms and Hands (426x640) | flat-vector | 27 ms; 17.88 / 19.37 / 0.946 / 17882 B | 22 ms; 17.92 / 19.80 / 0.944 / 2041 B | 57 ms; 19.00 / 48.02 / 1.000 / 175020 B | 31 ms; 17.71 / 19.29 / 0.940 / 28303 B | 27 ms; 16.79 / 16.25 / 0.931 / 4591 B |
| character | Held Parcel Box (426x640) | flat-vector | 23 ms; 18.43 / 22.44 / 0.968 / 5084 B | 30 ms; 18.34 / 21.78 / 0.973 / 1275 B | 48 ms; 18.88 / 45.60 / 1.000 / 66272 B | 25 ms; 17.50 / 19.95 / 0.956 / 10929 B | 23 ms; 17.00 / 16.79 / 0.950 / 3159 B |
| character | Topwear (426x640) | flat-vector | 25 ms; 20.56 / 25.34 / 0.982 / 7364 B | 21 ms; 20.96 / 26.76 / 0.988 / 1155 B | 42 ms; 21.66 / 45.49 / 1.000 / 97283 B | 29 ms; 20.75 / 25.85 / 0.985 / 17452 B | 27 ms; 20.05 / 23.93 / 0.978 / 2609 B |
| character | Satchel Strap (426x640) | flat-vector | 26 ms; 19.17 / 26.78 / 0.947 / 12296 B | 27 ms; 19.52 / 26.05 / 0.961 / 1467 B | 46 ms; 19.86 / 46.07 / 1.000 / 120407 B | 29 ms; 19.33 / 27.57 / 0.953 / 19248 B | 26 ms; 18.80 / 23.63 / 0.941 / 2561 B |
| character | Head (Source Base) (426x640) | flat-vector | 24 ms; 20.27 / 23.81 / 0.979 / 5030 B | 26 ms; 19.77 / 23.27 / 0.976 / 745 B | 42 ms; 23.71 / 49.90 / 1.000 / 96302 B | 27 ms; 20.14 / 23.61 / 0.981 / 11142 B | 25 ms; 19.85 / 22.71 / 0.977 / 1818 B |
| character | Antenna (426x640) | flat-vector | 18 ms; 16.43 / 18.45 / 0.878 / 865 B | 18 ms; 16.41 / 19.46 / 0.856 / 230 B | 23 ms; 17.08 / 47.48 / 1.000 / 22748 B | 20 ms; 16.48 / 17.23 / 0.895 / 2522 B | 20 ms; 16.07 / 17.68 / 0.798 / 267 B |
| character | Eyewear (Visor Band) (426x640) | flat-vector | 24 ms; 21.07 / 29.73 / 0.988 / 4030 B | 23 ms; 21.19 / 28.90 / 0.994 / 662 B | 34 ms; 21.49 / 45.56 / 1.000 / 56338 B | 26 ms; 21.07 / 29.58 / 0.989 / 11541 B | 23 ms; 20.43 / 26.33 / 0.979 / 1024 B |
| character | Eyes (426x640) | flat-vector | 19 ms; 15.74 / 36.07 / 0.969 / 487 B | 19 ms; 15.60 / 36.08 / 0.976 / 182 B | 22 ms; 15.03 / 45.25 / 1.000 / 15586 B | 19 ms; 15.71 / 38.51 / 0.942 / 2005 B | 18 ms; 15.65 / 36.19 / 0.952 / 213 B |
| retro-scene | Background (1280x720) | pixel-art | 130 ms; 47.89 / 46.64 / 1.000 / 1715 B | 135 ms; 47.91 / 46.66 / 1.000 / 418 B | 147 ms; 50.48 / 49.23 / 1.000 / 51840 B | 150 ms; 48.76 / 47.51 / 1.000 / 13314 B | 160 ms; 28.05 / 26.80 / 1.000 / 2248 B |
| retro-scene | Far (1280x720) | pixel-art | 104 ms; 20.26 / 29.60 / 0.994 / 17300 B | 97 ms; 20.04 / 29.59 / 0.995 / 2744 B | 234 ms; 19.32 / 31.52 / 1.000 / 398276 B | 176 ms; 20.36 / 31.55 / 0.993 / 130837 B | 144 ms; 20.00 / 29.83 / 0.989 / 9655 B |
| retro-scene | Midground (1280x720) | pixel-art | 282 ms; 24.33 / 27.85 / 0.994 / 178946 B | 160 ms; 22.32 / 22.79 / 0.995 / 11596 B | 1135 ms; 25.54 / 41.99 / 1.000 / 1989271 B | 858 ms; 25.10 / 35.61 / 0.992 / 675502 B | 634 ms; 23.16 / 25.95 / 0.988 / 88139 B |
| retro-scene | Terrain (1280x720) | pixel-art | 204 ms; 22.87 / 30.00 / 0.998 / 164439 B | 106 ms; 19.35 / 19.67 / 0.998 / 7388 B | 636 ms; 22.90 / 33.25 / 1.000 / 1408637 B | 472 ms; 23.16 / 32.80 / 0.998 / 520184 B | 355 ms; 22.49 / 27.22 / 0.997 / 61575 B |
| retro-scene | Actors (1280x720) | pixel-art | 77 ms; 16.36 / 20.72 / 0.982 / 38003 B | 80 ms; 16.26 / 18.21 / 0.983 / 5177 B | 135 ms; 16.50 / 49.67 / 1.000 / 269849 B | 91 ms; 16.39 / 22.25 / 0.979 / 60712 B | 79 ms; 16.18 / 16.65 / 0.971 / 12008 B |
| retro-scene | Foreground (1280x720) | pixel-art | 69 ms; 19.37 / 43.53 / 0.986 / 13041 B | 66 ms; 19.28 / 43.38 / 0.982 / 2142 B | 92 ms; 19.36 / 45.95 / 1.000 / 103404 B | 79 ms; 19.37 / 43.89 / 0.986 / 18204 B | 81 ms; 19.25 / 43.43 / 0.973 / 8561 B |

Generated by bench/summarize-vectorize.mjs from bench/results/vectorize.raw.jsonl (run by bench/run-vectorize.mjs).
