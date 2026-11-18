# v1.4 — GeoJSON export (premium, $2.99)

## Context
Coordly currently exports a cleaned CSV only. GIS users want to drop results straight into QGIS/ArcGIS/web maps, so v1.4 adds a **GeoJSON export** as a paid premium feature.

Decisions (confirmed):
- GeoJSON is **always premium** ($2.99), regardless of row count. CSV keeps its free-up-to-10-rows rule.
- **Separate purchase**: its own Stripe price and checkout; CSV and GeoJSON payments don't unlock each other.
- Feature properties = **all original columns** from the upload.

Key constraint: the backend sends `points` to the browser for every conversion, so the GeoJSON **must be built server-side** and only released by `/download` after Stripe verifies payment. Building it in `app.js` would bypass the paywall.

GeoJSON coordinates are always decimal degrees in `[lon, lat]` order (RFC 7946), even when DMS output is selected. If DMS output is selected, the DMS strings stay in the lat/lon properties.

Critical files: [backend/main.py](backend/main.py), [frontend/index.html](frontend/index.html), [frontend/app.js](frontend/app.js), [frontend/style.css](frontend/style.css), [backend/.env.example](backend/.env.example), [README.md](README.md).

---

## Step 1: Stripe price + config ✅ done
- In the Stripe Dashboard (test mode), create a one-time product "Coordly GeoJSON export", priced at $2.99. Copy its `price_...` ID.
- `main.py`: add `stripe_gis_export_price_id = os.getenv("STRIPE_GIS_EXPORT_PRICE_ID")` next to `stripe_price_id`. Bump `FastAPI(version="1.4")`.
- Add `STRIPE_GIS_EXPORT_PRICE_ID=price_...` to `.env.example`, the README env var list, and the Render env vars.

**Test:** restart uvicorn; `/docs` shows version 1.4; the app still converts/pays for CSV exactly as before.

## Step 2: Backend builds GeoJSON
- New pure function `build_geojson(df, out_df, lat_col, lon_col) -> str` in `main.py`:
  - One `Feature` per row: `geometry = {"type": "Point", "coordinates": [lon, lat]}` from `df` (numeric DD).
  - `properties` = that row of `out_df` (all original columns, lat/lon DMS-formatted if chosen). Convert NaN → `None` and numpy/pandas scalars → native Python (`out_df.astype(object).where(pd.notna(out_df), None).to_dict("records")`). Use `json.dumps(..., default=str)` so Excel dates/timestamps serialize.
  - Wrap in `{"type": "FeatureCollection", "features": [...]}`.
- Filename: `f"{stem}.geojson"`.

**Test:** add `backend/test_geojson.py` (pytest) that calls `build_geojson` on a small DataFrame and asserts: `[lon, lat]` order, feature count, NaN → `null`, extra columns present as properties, and `json.loads` round-trips. Also paste the output into geojson.io to confirm points land correctly.

## Step 3: Store a job for every conversion
GeoJSON is paid even for small files, so every conversion needs a job to hold it.
- Extend `store_job` to save `csv_text`, `csv_filename`, `geojson_text`, `geojson_filename`.
- `/convert`: always call `store_job(...)` and always return `job_id`. Keep the current CSV logic: free → return `csv_text`; over the limit → `needs_payment` + CSV `checkout_url`. **Never** return `geojson_text` from `/convert`.
- Memory is bounded by the existing 1 h TTL and 5 MB upload cap. (Jobs still vanish on a Render restart, the same as today.)

**Test:** `/docs` → POST `/convert` with a 3-row and an 11-row file. Both responses include `job_id` and neither contains GeoJSON. CSV behaviour is unchanged.

## Step 4: Product-aware checkout + download
- Generalise `create_checkout_url(job_id, product)` with `product in {"csv", "geojson"}`. It picks the price ID by product, sets `metadata={"job_id", "product"}`, and adds `&product=...` to `success_url`. It raises a 503 if that product's price ID is missing.
- New endpoint `POST /checkout` with params `job_id` and `product`. It returns `{"checkout_url"}`, or a 404 if the job is unknown or has expired. The GeoJSON checkout is created **on demand**, so we don't create a Stripe session for every conversion. The existing CSV checkout stays eager inside `/convert`.
- `/download`: read `product` from `session.metadata` (default `"csv"` for older sessions). Keep the existing paid / job_id-match checks. Return `{"product", "filename", "csv_text"}` or `{"product", "filename", "geojson_text"}`. A CSV payment session can never return GeoJSON, and vice versa.

**Test:** `/docs` → `/convert` (3 rows) → `/checkout?product=geojson` → open the URL and pay with `4242 4242 4242 4242` → copy `session_id` from the redirect → GET `/download` returns `geojson_text`. Then call `/download` with a **CSV** session for that job and confirm it returns no GeoJSON. An unpaid session returns 402.

## Step 5: UI: "Download GeoJSON" button + hidden premium button
`index.html`, after `downloadBtn`:
```html
<button id="geojsonBtn" disabled>Download GeoJSON</button>
<div id="geojsonPremium" class="paywall hidden">
  <p class="paywall-message">GeoJSON export is a premium feature for use in QGIS, ArcGIS and web maps.</p>
  <button type="button" id="geojsonPayBtn" class="stripe-pay-btn">Premium feature: Download for $2.99</button>
</div>
```
This reuses the existing `.paywall` / `.stripe-pay-btn` / `.hidden` styles. No new CSS is needed unless you want a distinct look. ("Dowload" is spelled correctly here as "Download".)

`app.js`: add references to the new elements. On a successful convert, store `lastJobId` (now always present) and enable `geojsonBtn`. On a convert error or a new conversion, reset everything and re-hide `geojsonPremium`. Clicking `geojsonBtn` toggles `geojsonPremium` while it is unpaid.

**Test:** convert a file → the GeoJSON button becomes enabled → clicking it reveals the $2.99 button, and clicking again hides it. Before any conversion, the GeoJSON button is disabled.

## Step 6: Wire the premium button to the paywall
- `geojsonPayBtn` click: POST `/checkout?job_id=...&product=geojson` → `window.location.href = checkout_url`. Show any error with `setStatus`.
- `handlePaymentReturn()`: after `/download`, branch on `data.product`.
  - `"geojson"` → set `lastGeojsonText` and `lastGeojsonFilename`, hide the premium box, and turn `geojsonBtn` into a real download with the status "Payment received. You can download your GeoJSON."
  - `"csv"` → existing behaviour.
- Pull the blob/anchor code from the `downloadBtn` handler into a `downloadText(text, filename, mimeType)` helper. Use it for CSV (`text/csv`) and for GeoJSON (`application/geo+json`).
- `geojsonBtn` click: if `lastGeojsonText` is set, download it; otherwise toggle the premium box (Step 5).

**Test (end to end):** convert the 3-row file → Download GeoJSON → Premium button → Stripe test card → redirected back → status confirms → Download GeoJSON saves `<name>.geojson` → drag it into geojson.io or QGIS, and the points and attributes are correct. Repeat with `helena_points_11.csv`: paying for the CSV does **not** unlock GeoJSON, and cancelling the checkout shows the existing "Payment cancelled" message.

## Step 7: Help text, SEO, docs
- Help list in `index.html`: add the step "Optional: Download GeoJSON (premium, $2.99) for GIS software."
- JSON-LD `featureList`: add "GeoJSON export for GIS software (premium)". Mention GeoJSON in the meta description.
- README: document `STRIPE_GIS_EXPORT_PRICE_ID` and the GeoJSON test flow.

**Test:** the Help panel shows the new step; the Schema Markup Validator passes with the updated JSON-LD.

---

## Notes / risks
- The "$2.99" label is hardcoded in the HTML and must match the Stripe price. The comment by the button should say so.
- After a GeoJSON payment, the page reloads, so the map and CSV state are lost. This is the same as the current CSV flow and is acceptable for v1.4.
- Branch: create `v1.4-geojson` from the current branch (it has uncommitted changes in `main.py`/`app.js`; commit or stash those first).
