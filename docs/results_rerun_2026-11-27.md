# Model comparison - SYNTHETIC test images only

All numbers come from synthetic renders; they are not real-photo results.

* Same split, input long side 1280 (RF-DETR 1272), 60 min wall-clock training budget each, seed 0.
* RF-DETR-Seg Nano runs ~25 min per epoch at 1272 px, so it got only 2 epochs in the budget; its numbers reflect the equal-time rule, not a converged model.
* **rfdetr_long** is a SUPPLEMENTARY run OUTSIDE the equal-time rule (up to 30 epochs, early stopping on validation); compare it with the others only as "what RF-DETR reaches when trained longer".
* warp, then crop = 4-corner warp first, axis-aligned crop only when the warp gives no read.
* Decoder for all three inputs: zxing-cpp, LocalAverage binarizer with GlobalHistogram fallback.
* **oracle** = ground-truth corners pushed through the same scoring: the ceiling for each ppm bin (and, in the corner-error column, the floor of the mask -> quad conversion).

## Summary

| model | params (M) | license | rig AP50 | rig AP50:95 | handheld AP50 | handheld AP50:95 | rig corner err (px, median) | GPU ms/img model / pipeline | CPU ms/img model / pipeline |
|---|---|---|---|---|---|---|---|---|---|
| maskrcnn | 43.9 | BSD-3-Clause (torchvision code); COCO-pretrained weights | 1.000 | 0.859 | 0.990 | 0.806 | 1.98 | 51 / 126 | 856 / 918 |
| yolo11n | 2.9 | AGPL-3.0 (Ultralytics) or Ultralytics Enterprise License | 1.000 | 0.915 | 0.979 | 0.686 | 1.54 | 8 / 103 | 39 / 176 |

Latency, one image at a time: *model* = pre-processing + forward pass + the model's own post-processing at network resolution (comparable across models); *pipeline* = also full-resolution masks, RLE and contours (CPU-bound, the same work for every model).

## Camera-decision ppm bins - rig

Read rate = share of codes decoded correctly; wrong = decoded text that is not the code's payload.

| model | bin | codes | detected | corner err median px | full image read / wrong | axis-aligned crop read / wrong | 4-corner warp read / wrong | warp, then crop if no read read / wrong |
|---|---|---|---|---|---|---|---|---|
| maskrcnn | 8MP on PLA base [3.5,4) | 209 | 100.0% | 1.92 | 64.1% / 0 | 89.0% / 0 | 91.9% / 0 | 96.7% / 0 |
| maskrcnn | 12MP on PLA base [4.5,5) | 165 | 100.0% | 1.97 | 79.4% / 0 | 95.8% / 0 | 95.8% / 0 | 98.8% / 0 |
| yolo11n | 8MP on PLA base [3.5,4) | 209 | 100.0% | 1.50 | 64.1% / 0 | 88.0% / 0 | 87.6% / 0 | 96.7% / 0 |
| yolo11n | 12MP on PLA base [4.5,5) | 165 | 100.0% | 1.55 | 79.4% / 0 | 95.2% / 0 | 95.2% / 0 | 100.0% / 0 |

## Camera-decision ppm bins - handheld

Read rate = share of codes decoded correctly; wrong = decoded text that is not the code's payload.

| model | bin | codes | detected | corner err median px | full image read / wrong | axis-aligned crop read / wrong | 4-corner warp read / wrong | warp, then crop if no read read / wrong |
|---|---|---|---|---|---|---|---|---|
| maskrcnn | 8MP on PLA base [3.5,4) | 267 | 98.9% | 3.51 | 59.2% / 0 | 77.9% / 0 | 25.1% / 0 | 80.1% / 0 |
| maskrcnn | 12MP on PLA base [4.5,5) | 245 | 99.6% | 3.50 | 66.9% / 0 | 86.9% / 0 | 37.1% / 0 | 90.2% / 0 |
| yolo11n | 8MP on PLA base [3.5,4) | 267 | 97.4% | 5.25 | 59.2% / 0 | 77.9% / 0 | 19.9% / 0 | 79.0% / 0 |
| yolo11n | 12MP on PLA base [4.5,5) | 245 | 95.9% | 4.64 | 66.9% / 0 | 83.7% / 0 | 40.0% / 0 | 86.5% / 0 |

## All ppm bins - rig

### maskrcnn

| bin | codes | detected | corner err mean / median px | full image read / wrong | axis-aligned crop read / wrong | 4-corner warp read / wrong | warp, then crop if no read read / wrong |
|---|---|---|---|---|---|---|---|
| all | 2029 | 100.0% | 2.16 / 1.98 | 80.7% / 0 | 88.5% / 0 | 88.7% / 0 | 94.6% / 0 |
| [2,2.5) | 205 | 100.0% | 1.92 / 1.87 | 70.7% / 0 | 72.2% / 0 | 48.3% / 0 | 75.6% / 0 |
| [2.5,3) | 172 | 100.0% | 1.63 / 1.60 | 70.9% / 0 | 80.2% / 0 | 71.5% / 0 | 84.9% / 0 |
| [3,3.5) | 178 | 100.0% | 1.79 / 1.78 | 73.6% / 0 | 92.1% / 0 | 88.2% / 0 | 98.3% / 0 |
| [3.5,4) | 209 | 100.0% | 1.95 / 1.92 | 64.1% / 0 | 89.0% / 0 | 91.9% / 0 | 96.7% / 0 |
| [4,4.5) | 192 | 100.0% | 2.07 / 1.95 | 73.4% / 0 | 93.2% / 0 | 94.8% / 0 | 97.4% / 0 |
| [4.5,5) | 165 | 100.0% | 1.96 / 1.97 | 79.4% / 0 | 95.8% / 0 | 95.8% / 0 | 98.8% / 0 |
| [5,5.5) | 178 | 100.0% | 1.99 / 1.92 | 83.1% / 0 | 93.3% / 0 | 98.9% / 0 | 100.0% / 0 |
| [5.5,6) | 157 | 100.0% | 2.37 / 2.13 | 85.4% / 0 | 88.5% / 0 | 98.7% / 0 | 98.7% / 0 |
| [6,6.5) | 155 | 100.0% | 2.63 / 2.27 | 94.2% / 0 | 90.3% / 0 | 97.4% / 0 | 97.4% / 0 |
| [6.5,7) | 135 | 100.0% | 2.17 / 2.15 | 100.0% / 0 | 94.1% / 0 | 100.0% / 0 | 100.0% / 0 |
| [7,7.5) | 144 | 100.0% | 2.79 / 2.18 | 94.4% / 0 | 85.4% / 0 | 96.5% / 0 | 96.5% / 0 |
| [7.5,8) | 135 | 100.0% | 3.11 / 2.45 | 96.3% / 0 | 91.1% / 0 | 95.6% / 0 | 96.3% / 0 |
| [8,9) | 4 | 100.0% | 2.28 / 2.28 | 100.0% / 0 | 100.0% / 0 | 100.0% / 0 | 100.0% / 0 |
| 8MP on PLA base [3.5,4) | 209 | 100.0% | 1.95 / 1.92 | 64.1% / 0 | 89.0% / 0 | 91.9% / 0 | 96.7% / 0 |
| 12MP on PLA base [4.5,5) | 165 | 100.0% | 1.96 / 1.97 | 79.4% / 0 | 95.8% / 0 | 95.8% / 0 | 98.8% / 0 |

### yolo11n

| bin | codes | detected | corner err mean / median px | full image read / wrong | axis-aligned crop read / wrong | 4-corner warp read / wrong | warp, then crop if no read read / wrong |
|---|---|---|---|---|---|---|---|
| all | 2029 | 100.0% | 1.80 / 1.54 | 80.7% / 0 | 88.9% / 0 | 87.1% / 0 | 94.8% / 0 |
| [2,2.5) | 205 | 100.0% | 1.42 / 1.37 | 70.7% / 0 | 74.6% / 0 | 49.3% / 0 | 77.1% / 0 |
| [2.5,3) | 172 | 100.0% | 1.41 / 1.38 | 70.9% / 0 | 81.4% / 0 | 66.9% / 0 | 84.9% / 0 |
| [3,3.5) | 178 | 100.0% | 1.53 / 1.38 | 73.6% / 0 | 93.3% / 0 | 87.1% / 0 | 98.9% / 0 |
| [3.5,4) | 209 | 100.0% | 1.59 / 1.50 | 64.1% / 0 | 88.0% / 0 | 87.6% / 0 | 96.7% / 0 |
| [4,4.5) | 192 | 99.5% | 1.75 / 1.53 | 73.4% / 0 | 92.2% / 0 | 92.7% / 0 | 97.4% / 0 |
| [4.5,5) | 165 | 100.0% | 1.72 / 1.55 | 79.4% / 0 | 95.2% / 0 | 95.2% / 0 | 100.0% / 0 |
| [5,5.5) | 178 | 100.0% | 1.68 / 1.55 | 83.1% / 0 | 93.3% / 0 | 97.8% / 0 | 99.4% / 0 |
| [5.5,6) | 157 | 100.0% | 2.03 / 1.70 | 85.4% / 0 | 90.4% / 0 | 94.9% / 0 | 98.1% / 0 |
| [6,6.5) | 155 | 100.0% | 2.15 / 1.62 | 94.2% / 0 | 89.7% / 0 | 97.4% / 0 | 97.4% / 0 |
| [6.5,7) | 135 | 100.0% | 1.82 / 1.72 | 100.0% / 0 | 95.6% / 0 | 99.3% / 0 | 100.0% / 0 |
| [7,7.5) | 144 | 100.0% | 2.41 / 1.80 | 94.4% / 0 | 87.5% / 0 | 95.1% / 0 | 96.5% / 0 |
| [7.5,8) | 135 | 100.0% | 2.45 / 1.73 | 96.3% / 0 | 89.6% / 0 | 96.3% / 0 | 96.3% / 0 |
| [8,9) | 4 | 100.0% | 2.17 / 2.20 | 100.0% / 0 | 100.0% / 0 | 100.0% / 0 | 100.0% / 0 |
| 8MP on PLA base [3.5,4) | 209 | 100.0% | 1.59 / 1.50 | 64.1% / 0 | 88.0% / 0 | 87.6% / 0 | 96.7% / 0 |
| 12MP on PLA base [4.5,5) | 165 | 100.0% | 1.72 / 1.55 | 79.4% / 0 | 95.2% / 0 | 95.2% / 0 | 100.0% / 0 |

## All ppm bins - handheld

### maskrcnn

| bin | codes | detected | corner err mean / median px | full image read / wrong | axis-aligned crop read / wrong | 4-corner warp read / wrong | warp, then crop if no read read / wrong |
|---|---|---|---|---|---|---|---|
| all | 2725 | 98.0% | 4.04 / 3.56 | 65.2% / 0 | 72.9% / 0 | 28.7% / 0 | 75.1% / 0 |
| [1.5,2) | 54 | 68.5% | 2.85 / 2.61 | 9.3% / 0 | 13.0% / 0 | 0.0% / 0 | 13.0% / 0 |
| [2,2.5) | 253 | 95.7% | 2.90 / 2.87 | 31.6% / 0 | 34.8% / 0 | 4.7% / 0 | 35.2% / 0 |
| [2.5,3) | 330 | 98.8% | 3.14 / 3.10 | 41.8% / 0 | 50.0% / 0 | 10.3% / 0 | 51.2% / 0 |
| [3,3.5) | 302 | 98.7% | 3.22 / 3.12 | 52.0% / 0 | 64.9% / 0 | 24.5% / 0 | 67.9% / 0 |
| [3.5,4) | 267 | 98.9% | 3.61 / 3.51 | 59.2% / 0 | 77.9% / 0 | 25.1% / 0 | 80.1% / 0 |
| [4,4.5) | 257 | 100.0% | 3.63 / 3.41 | 69.3% / 0 | 83.3% / 0 | 35.8% / 0 | 86.0% / 0 |
| [4.5,5) | 245 | 99.6% | 3.89 / 3.50 | 66.9% / 0 | 86.9% / 0 | 37.1% / 0 | 90.2% / 0 |
| [5,5.5) | 222 | 99.1% | 4.36 / 4.10 | 72.1% / 0 | 88.3% / 0 | 36.0% / 0 | 88.7% / 0 |
| [5.5,6) | 179 | 100.0% | 4.53 / 4.37 | 83.2% / 0 | 91.1% / 0 | 38.0% / 0 | 92.7% / 0 |
| [6,6.5) | 154 | 99.4% | 4.86 / 4.57 | 95.5% / 0 | 91.6% / 0 | 39.6% / 0 | 93.5% / 0 |
| [6.5,7) | 134 | 100.0% | 5.53 / 4.66 | 92.5% / 0 | 87.3% / 0 | 40.3% / 0 | 88.1% / 0 |
| [7,7.5) | 117 | 98.3% | 5.51 / 4.95 | 98.3% / 0 | 89.7% / 0 | 36.8% / 0 | 94.0% / 0 |
| [7.5,8) | 94 | 100.0% | 5.27 / 4.95 | 98.9% / 0 | 94.7% / 0 | 44.7% / 0 | 96.8% / 0 |
| [8,9) | 56 | 98.2% | 6.10 / 4.41 | 94.6% / 0 | 80.4% / 0 | 57.1% / 0 | 87.5% / 0 |
| [9,12) | 54 | 88.9% | 8.01 / 5.19 | 92.6% / 0 | 66.7% / 0 | 53.7% / 0 | 77.8% / 0 |
| 8MP on PLA base [3.5,4) | 267 | 98.9% | 3.61 / 3.51 | 59.2% / 0 | 77.9% / 0 | 25.1% / 0 | 80.1% / 0 |
| 12MP on PLA base [4.5,5) | 245 | 99.6% | 3.89 / 3.50 | 66.9% / 0 | 86.9% / 0 | 37.1% / 0 | 90.2% / 0 |

### yolo11n

| bin | codes | detected | corner err mean / median px | full image read / wrong | axis-aligned crop read / wrong | 4-corner warp read / wrong | warp, then crop if no read read / wrong |
|---|---|---|---|---|---|---|---|
| all | 2725 | 94.3% | 6.38 / 4.99 | 65.2% / 0 | 70.9% / 0 | 29.1% / 0 | 72.5% / 0 |
| [1.5,2) | 54 | 70.4% | 5.00 / 4.79 | 9.3% / 0 | 14.8% / 0 | 0.0% / 0 | 14.8% / 0 |
| [2,2.5) | 253 | 84.2% | 5.20 / 4.36 | 31.6% / 0 | 32.0% / 0 | 5.1% / 0 | 32.4% / 0 |
| [2.5,3) | 330 | 89.7% | 5.47 / 4.68 | 41.8% / 0 | 46.1% / 0 | 8.5% / 0 | 46.1% / 0 |
| [3,3.5) | 302 | 93.7% | 5.30 / 4.54 | 52.0% / 0 | 61.3% / 0 | 16.9% / 0 | 62.9% / 0 |
| [3.5,4) | 267 | 97.4% | 6.08 / 5.25 | 59.2% / 0 | 77.9% / 0 | 19.9% / 0 | 79.0% / 0 |
| [4,4.5) | 257 | 95.3% | 6.19 / 4.88 | 69.3% / 0 | 79.0% / 0 | 28.0% / 0 | 80.9% / 0 |
| [4.5,5) | 245 | 95.9% | 6.37 / 4.64 | 66.9% / 0 | 83.7% / 0 | 40.0% / 0 | 86.5% / 0 |
| [5,5.5) | 222 | 97.7% | 6.64 / 5.17 | 72.1% / 0 | 86.0% / 0 | 41.4% / 0 | 86.5% / 0 |
| [5.5,6) | 179 | 98.3% | 7.10 / 5.55 | 83.2% / 0 | 87.2% / 0 | 43.0% / 0 | 89.9% / 0 |
| [6,6.5) | 154 | 98.7% | 7.54 / 5.18 | 95.5% / 0 | 91.6% / 0 | 50.0% / 0 | 92.9% / 0 |
| [6.5,7) | 134 | 100.0% | 7.70 / 5.58 | 92.5% / 0 | 88.8% / 0 | 47.0% / 0 | 88.8% / 0 |
| [7,7.5) | 117 | 95.7% | 7.61 / 6.14 | 98.3% / 0 | 84.6% / 0 | 41.9% / 0 | 88.9% / 0 |
| [7.5,8) | 94 | 98.9% | 6.92 / 5.41 | 98.9% / 0 | 95.7% / 0 | 54.3% / 0 | 97.9% / 0 |
| [8,9) | 56 | 100.0% | 7.20 / 4.60 | 94.6% / 0 | 87.5% / 0 | 62.5% / 0 | 91.1% / 0 |
| [9,12) | 54 | 100.0% | 9.36 / 5.35 | 92.6% / 0 | 74.1% / 0 | 61.1% / 0 | 87.0% / 0 |
| 8MP on PLA base [3.5,4) | 267 | 97.4% | 6.08 / 5.25 | 59.2% / 0 | 77.9% / 0 | 19.9% / 0 | 79.0% / 0 |
| 12MP on PLA base [4.5,5) | 245 | 95.9% | 6.37 / 4.64 | 66.9% / 0 | 83.7% / 0 | 40.0% / 0 | 86.5% / 0 |

