# Coordly

Coordly (this repo is still named CoordClean-Web) is a small web app for cleaning up GIS coordinate files. Upload a CSV or XLSX, see your points on a map, and download the cleaned result as decimal degrees or DMS.

In v1.4, CSV downloads are free for up to 10 valid rows. Larger CSVs require payment. GeoJSON costs $2.99 for any file size. Each purchase unlocks only the selected format for that conversion.

## Running it locally

You'll want two terminals open.

**Backend** — from the `backend` folder:

```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
uvicorn main:app --reload --port 8000
```

Swagger UI lives at http://127.0.0.1:8000/docs if you want to poke at the API directly.

**Frontend** — from the repo root (not from inside `frontend/`):

```powershell
python -m http.server 5500
```

Then open http://127.0.0.1:5500/frontend/

On Windows, stick to `127.0.0.1` instead of `localhost` — I've had browsers hang on localhost for no obvious reason.

Pages served from `127.0.0.1` or `localhost` automatically use the API at `http://127.0.0.1:8000`. Hosted pages use Render.

## Stripe setup

Create a file at `backend/.env` (copy from `backend/.env.example`; it's gitignored):

```
STRIPE_SECRET_KEY=sk_test_...
STRIPE_PRICE_ID=price_...
STRIPE_GIS_EXPORT_PRICE_ID=price_...
FRONTEND_BASE_URL=http://127.0.0.1:5500/frontend
FREE_ROW_LIMIT=10
```

What those are:

- `STRIPE_SECRET_KEY` — test key from Stripe Dashboard → Developers → API keys (`sk_test_...` for local dev)
- `STRIPE_PRICE_ID` — one-time product Price ID from Stripe Dashboard → Products (`price_...`)
- `STRIPE_GIS_EXPORT_PRICE_ID` — one-time $2.99 Price ID for the premium GIS export, GeoJSON (`price_...`)
- `FRONTEND_BASE_URL` — where Stripe sends the user after checkout
- `FREE_ROW_LIMIT` — row count before the paywall kicks in (defaults to 10 if omitted)
- `CORS_ORIGIN` — only needed in production; set to your live frontend URL on Render (see Deploy section)

### Test both downloads

Use a Stripe test key and two test-mode prices. Keep the GeoJSON price in sync with the button and Help text in `frontend/index.html`.

1. Upload a CSV with Lat and Lon columns and up to 10 valid rows. Choose DMS, convert and confirm the CSV downloads for free.
2. Click **Download GeoJSON** to show the $2.99 button. Start checkout and cancel. Confirm the cancellation message.
3. Convert again and complete GeoJSON checkout with test card `4242 4242 4242 4242`, any future expiry and any three-digit CVC.
4. After payment confirmation, click **Download GeoJSON**. Open the file in QGIS or ArcGIS Pro (JSON To Features). Check the point locations and all original columns. Geometry uses decimal degrees in longitude, latitude order. Coordinate properties use the selected format.
5. Repeat with 11 valid rows and pay for CSV. Confirm the CSV downloads and GeoJSON still requires payment. Repeat with GeoJSON and confirm paid CSV stays locked.

Returning from Stripe clears the map and restores only the purchased export.

## Input format

The app looks for lat/lon columns by header name — things like Lat/Lon, Latitude/Longitude, or Y/X. Case doesn't matter. It handles both decimal degrees and DMS strings in the input cells.

## API

- `POST /convert` returns points and a `job_id` plus either free `csv_text` or a CSV `checkout_url` with `needs_payment` set to true.
- `POST /checkout?job_id=...&product=geojson` returns the GeoJSON `checkout_url`.
- `GET /download?job_id=...&session_id=...` verifies payment and returns `product`, `filename` and only the purchased `csv_text` or `geojson_text`.

## Deploy

Backend goes on [Render](https://render.com), frontend on Hostinger. Full step-by-step is in [.cursor/plans/Hosting.md](.cursor/plans/Hosting.md).

Short version:

- **Phase 1** — Deploy `backend/` as a Render Web Service. Set env vars from `backend/.env.example`. Test with `/docs`.
- **Phase 2** — Buy domain, upload `frontend/` files to Hostinger, set `CORS_ORIGIN` and `FRONTEND_BASE_URL` on Render, update `app.js` with your Render API URL.

Production env vars on Render:

- `STRIPE_SECRET_KEY`, `STRIPE_PRICE_ID`, `STRIPE_GIS_EXPORT_PRICE_ID`, `FRONTEND_BASE_URL`, `CORS_ORIGIN`, `FREE_ROW_LIMIT`

Render free tier spins down when idle (slow first request) and restarts wipe in-memory jobs — users re-convert if that happens.

## Caveats

- Job storage is in-memory with a one-hour expiry — a server restart means the user re-converts
- No rate limiting on `/convert` yet

Current stable tag: `v1.3.0`
