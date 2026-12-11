# Loan prototype (ต้นแบบระบบยืม-คืน)

Clickable prototype of the slide / paraffin-block archive app: intake, search, borrow, return.
All data is fictional and stays in the browser (localStorage). "รีเซ็ตข้อมูล" restores the demo data.
The intake screen simulates the segmentation model with random IDs.

Run from the repo root, then open http://localhost:8765:

```bash
python -m http.server 8765 --directory loan-prototype
```

## Credits

- `css/tokens.css`, `css/uikit.css`: Xenon UI design pack from
  [eroth0s/design-md](https://github.com/eroth0s/design-md), MIT License, Copyright (c) 2026 Mags7z.
- `assets/fonts/`: LINE Seed Sans TH by LY Corporation, SIL Open Font License 1.1.
