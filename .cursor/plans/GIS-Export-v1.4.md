# v1.4 — GeoJSON export (premium, $2.99)

## Context

Coordly only exports a cleaned CSV today. v1.4 adds a **GeoJSON export** so GIS users can load results straight into ArcGIS Pro, QGIS or web maps.

### Decisions

| Decision | Choice |
|---|---|
| When is GeoJSON paid? | Always — $2.99, no matter how many rows |
| CSV pricing | Unchanged — free up to 10 rows, paid above that |
| CSV vs GeoJSON payments | Separate — paying for one does not unlock the other |
| GeoJSON properties | All columns from the uploaded file |

### Rules to keep in mind

- **Build GeoJSON on the backend only.** The browser already receives the map points. Building GeoJSON in `app.js` would give the paid file away for free.
- **Coordinates are always decimal degrees, `[lon, lat]`.** This is required by the GeoJSON spec (RFC 7946).
- **DMS stays in the properties.** If the user picks DMS output, the lat/lon properties hold the DMS text.

### Files involved

- [backend/main.py](../../backend/main.py)
- [backend/.env.example](../../backend/.env.example)
- [frontend/index.html](../../frontend/index.html)
- [frontend/app.js](../../frontend/app.js)
- [README.md](../../README.md)

---

## Step 1: Stripe price and config ✅ done

**Changes**
- Stripe: one-time $2.99 product for the GIS export (test and live).
- `main.py`: read `STRIPE_GIS_EXPORT_PRICE_ID` into `stripe_gis_export_price_id`.
- `main.py`: bump the API version to 1.4.
- `.env.example` and README: document `STRIPE_GIS_EXPORT_PRICE_ID`.

**Test**
1. Restart uvicorn.
2. `/docs` shows version 1.4.
3. A CSV conversion and download work exactly as before.

**Still to do at deploy:** add `STRIPE_GIS_EXPORT_PRICE_ID` to Render's env vars.

---

## Step 2: Backend builds the GeoJSON ✅ done

**Changes**
- New function `build_geojson(df, out_df, lat_col, lon_col)` in `main.py`.
- Each row becomes one Point feature.
- Each feature's properties are that row's columns.
- Blank cells become `null`; Excel dates become text.
- Not called by any endpoint yet.

**Test**
1. Generate a sample `.geojson`.
2. Load it in ArcGIS Pro with **JSON To Features**.
3. Points land in the right place and the attribute table is correct. ✅ Passed

**Optional:** `backend/test_exports.py` has 4 quick automated checks. Run them with `python -m pytest` from `backend/`. The file is kept locally and **not committed**.

---

## Step 3: Save a job for every conversion

GeoJSON is paid even for small files, so every conversion must be saved on the server until the user pays.

**Changes**
- `store_job` saves both outputs: CSV text and filename, plus GeoJSON text and filename.
- `/convert` always saves a job and always returns a `job_id`.
- `/convert` **never** returns the GeoJSON itself.
- CSV behavior stays the same:
  - 10 rows or fewer → CSV returned for free.
  - More than 10 rows → payment required.

**Notes**
- Memory use is limited by the existing 1-hour expiry and 5 MB upload cap.
- Saved jobs are still lost if Render restarts (same as today).

**Test** (in `/docs`)
1. POST `/convert` with a small file (≤10 rows).
2. POST `/convert` with a large file (>10 rows).
3. Both responses include a `job_id`.
4. Neither response contains any GeoJSON.
5. CSV results are the same as before.

---

## Step 4: Separate checkout and download per product

**Changes**
- `create_checkout_url` takes a product: `"csv"` or `"geojson"`.
  - Uses the matching Stripe price.
  - Stores the product in the Stripe session's metadata.
- New endpoint `POST /checkout?job_id=...&product=geojson`.
  - Creates the GeoJSON checkout only when the user clicks to buy.
  - Returns 404 if the job has expired.
- `/download` checks which product was paid for:
  - GeoJSON payment → returns the GeoJSON.
  - CSV payment → returns the CSV.
  - A CSV payment can never return the GeoJSON, and vice versa.

**Test** (in `/docs`, Stripe test mode)
1. Convert a small file and copy the `job_id`.
2. Call `/checkout` with `product=geojson` and open the returned URL.
3. Pay with test card `4242 4242 4242 4242`.
4. Copy the `session_id` from the redirect URL.
5. Call `/download` → it returns the GeoJSON.
6. Call `/download` with a CSV payment session → no GeoJSON returned.
7. Call `/download` with an unpaid session → error 402.

---

## Step 5: Add the buttons to the page

**Changes in `index.html`** (below the CSV download button)

```html
<button id="geojsonBtn" disabled>Download GeoJSON</button>
<div id="geojsonPremium" class="paywall hidden">
  <p class="paywall-message">GeoJSON export is a premium feature. Thanks for supporting us!.</p>
  <!-- Price must match STRIPE_GIS_EXPORT_PRICE_ID in Stripe -->
  <button type="button" id="geojsonPayBtn" class="stripe-pay-btn">Premium feature: Download for $2.99</button>
</div>
```

- Reuses existing styles; no new CSS needed.

**Changes in `app.js`**
- "Download GeoJSON" is greyed out until a file is converted.
- Clicking it shows or hides the $2.99 button.
- Starting a new conversion, or an error, resets both buttons.
- The $2.99 button does nothing yet (wired up in Step 6).

**Test** (in the browser)
1. Before converting, "Download GeoJSON" is greyed out.
2. Convert a file → the button becomes clickable.
3. Click it → the $2.99 button appears.
4. Click it again → the $2.99 button hides.

---

## Step 6: Connect the $2.99 button to Stripe

**Changes in `app.js`**
- $2.99 button → calls `/checkout` → sends the user to Stripe.
- After payment, the page reads which product was paid for:
  - GeoJSON → "Download GeoJSON" now downloads the file.
  - CSV → same as today.
- Shared `downloadText()` helper for both downloads:
  - CSV saves as `.csv`.
  - GeoJSON saves as `.geojson`.
- Errors show in the status message.

**Test** (full flow, Stripe test mode)
1. Convert a small file.
2. Click "Download GeoJSON", then the $2.99 button.
3. Pay with test card `4242 4242 4242 4242`.
4. Back on the page, the status confirms payment.
5. Click "Download GeoJSON" → a `.geojson` file downloads.
6. Load it in ArcGIS Pro → points and attributes are correct.
7. Convert a large file and pay for the CSV → GeoJSON is still locked.
8. Start a GeoJSON checkout and cancel → "Payment cancelled" message.

---

## Step 7: Help text, SEO and docs

**Changes**
- Help panel: add "Optional: Download GeoJSON (premium, $2.99) for GIS software."
- SEO structured data: add "GeoJSON export for GIS software (premium)".
- Meta description: mention GeoJSON.
- README: document the GeoJSON test flow.

**Test**
1. The Help panel shows the new step.
2. The Schema Markup Validator (validator.schema.org) passes.

---

## Notes and risks

- **Price shown in two places.** "$2.99" is typed into the HTML. If the Stripe price changes, update the button too.
- **Page state resets after payment.** Returning from Stripe reloads the page, so the map and CSV are cleared. This matches the current CSV flow and is fine for v1.4.
- **Test files.** `helena_points.csv` and `helena_points_11.csv` (mentioned in the README) aren't in the repo. Use any small (≤10 rows) and large (>10 rows) file.
- **Watch for Stage All.** `backend/test_exports.py` is untracked on purpose; don't stage it with `git add .` or "Stage All Changes".
