// backend URLs Config
const localPreview = ["localhost", "127.0.0.1"].includes(window.location.hostname);
const apiBase = localPreview ? "http://127.0.0.1:8000" : "https://coordly-api.onrender.com";

// initialize the map
const map = L.map("map").setView([39.5, -98.35], 4);

L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
  maxZoom: 19,
  attribution: "&copy; OpenStreetMap contributors",
}).addTo(map);

const markersLayer = L.layerGroup().addTo(map);

// DOM page elements
const fileInput = document.getElementById("fileInput");
const outputFormat = document.getElementById("outputFormat");
const convertBtn = document.getElementById("convertBtn");
const downloadBtn = document.getElementById("downloadBtn");
const statusEl = document.getElementById("status");
const helpBtn = document.getElementById("HelpBtn");
const helpText = document.getElementById("helpText");
const paywall = document.getElementById("paywall");
const stripePayBtn = document.getElementById("stripePayBtn");

const geojsonBtn = document.getElementById("geojsonBtn");
const geojsonPremium = document.getElementById("geojsonPremium");
const geojsonPayBtn = document.getElementById("geojsonPayBtn");

let lastCsvText = null;
let lastGeojsonText = null;
let lastFilename = null;
let lastJobId = null;
let lastCheckoutUrl = null;

// set the status based on whether the conversion is successful or not
function setStatus(message, kind) {
  statusEl.textContent = message;
  statusEl.className = kind || "";
}

function resetExports() {
  lastCsvText = lastGeojsonText = lastFilename = lastJobId = lastCheckoutUrl = null;
  downloadBtn.disabled = geojsonBtn.disabled = true;
  paywall.classList.add("hidden");
  geojsonPremium.close();
}

// render the points on the map
function renderPoints(points) {
  markersLayer.clearLayers();

  if (!points || points.length === 0) {
    setStatus("No points to display.", "info");
    return;
  }

  const latLngs = [];
  points.forEach((p, i) => {
    const marker = L.marker([p.lat, p.lon]);
    marker.bindPopup(p.label ? p.label : "Row " + (i + 1));
    marker.addTo(markersLayer);
    latLngs.push([p.lat, p.lon]);
  });

  map.fitBounds(latLngs, { padding: [30, 30] });
}

// handle the payment return from the Stripe checkout
async function handlePaymentReturn() {
  const params = new URLSearchParams(window.location.search);
  const sessionId = params.get("session_id");
  const jobId = params.get("job_id");

  if (params.get("cancelled") === "1") {
    history.replaceState(null, "", window.location.pathname);
    setStatus("Payment cancelled. Convert again when you're ready.", "info");
    return;
  }

  if (!sessionId || !jobId) {
    return;
  }

  convertBtn.disabled = true;
  setStatus("Verifying payment...", "info");

  try {
    const url =
      apiBase + "/download" +
      "?job_id=" +
      encodeURIComponent(jobId) +
      "&session_id=" +
      encodeURIComponent(sessionId);
    const response = await fetch(url);

    if (!response.ok) {
      const errorBody = await response.json().catch(() => ({}));
      throw new Error(errorBody.detail || "Status " + response.status);
    }

    const data = await response.json();
    lastFilename = data.filename;
    lastJobId = jobId;
    if (data.product === "geojson" && data.geojson_text) {
      lastGeojsonText = data.geojson_text;
      geojsonBtn.removeAttribute("aria-haspopup");
    } else if (data.product === "csv" && data.csv_text) {
      lastCsvText = data.csv_text;
      downloadBtn.disabled = false;
    } else {
      throw new Error("Missing paid export.");
    }
    geojsonBtn.disabled = false;
    setStatus(`Payment received. Download your ${lastGeojsonText ? "GeoJSON" : "CSV"} file.`, "success");
    history.replaceState(null, "", window.location.pathname);
  } catch (err) {
    setStatus(err.message, "error");
    history.replaceState(null, "", window.location.pathname);
  } finally {
    convertBtn.disabled = false;
  }
}

convertBtn.addEventListener("click", async () => {
  resetExports();
  geojsonBtn.setAttribute("aria-haspopup", "dialog");
  const file = fileInput.files[0];
  if (!file) {
    setStatus("Please choose a CSV or XLSX file first.", "error");
    return;
  }

  setStatus("Converting...", "info");
  convertBtn.disabled = true;

  const formData = new FormData();
  formData.append("file", file);
  formData.append("output_format", outputFormat.value);

  try {
    const response = await fetch(apiBase + "/convert", {
      method: "POST",
      body: formData,
    });

    if (!response.ok) {
      const errorBody = await response.json().catch(() => ({}));
      throw new Error(errorBody.detail || "Status " + response.status);
    }

    const data = await response.json();
    renderPoints(data.points || []);

    lastJobId = data.job_id;
    geojsonBtn.disabled = false;
    if (data.needs_payment) {
      lastCheckoutUrl = data.checkout_url;
      paywall.classList.remove("hidden");
    } else {
      lastCsvText = data.csv_text;
      lastFilename = data.filename;
      downloadBtn.disabled = false;
    }

    if (data.dropped_count > 0) {
      setStatus(
        `Converted ${data.row_count} row(s). ${data.dropped_count} row(s) couldn't be parsed and were dropped.`,
        "info"
      );
    } else if (!data.needs_payment) {
      setStatus("Conversion complete.", "success");
    } else {
      setStatus(
        `Converted ${data.row_count} row(s). Pay to download the cleaned file.`,
        "info"
      );
    }
  } catch (err) {
    markersLayer.clearLayers();
    resetExports();
    setStatus(err.message, "error");
  } finally {
    convertBtn.disabled = false;
  }
});

// pay to download the cleaned CSV file
stripePayBtn.addEventListener("click", () => {
  if (lastCheckoutUrl) {
    window.location.href = lastCheckoutUrl;
  } else {
    setStatus("Convert a file first.", "error");
  }
});

function downloadText(text, filename, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

downloadBtn.addEventListener("click", () => {
  if (lastCsvText) downloadText(lastCsvText, lastFilename || "coordclean.csv", "text/csv");
});

geojsonBtn.addEventListener("click", () => {
  if (lastGeojsonText) {
    downloadText(lastGeojsonText, lastFilename || "coordclean.geojson", "application/geo+json");
  } else {
    geojsonPremium.showModal();
  }
});

geojsonPayBtn.addEventListener("click", async () => {
  geojsonPremium.close();
  if (!lastJobId) {
    setStatus("GeoJSON checkout is unavailable. The server returned no conversion ID.", "error");
    return;
  }
  geojsonPayBtn.disabled = convertBtn.disabled = true;
  setStatus("Opening GeoJSON checkout...", "info");
  try {
    const params = new URLSearchParams({ job_id: lastJobId, product: "geojson" });
    const response = await fetch(`${apiBase}/checkout?${params}`, { method: "POST" });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.checkout_url) {
      throw new Error(data.detail || "Could not start GeoJSON checkout.");
    }
    window.location.href = data.checkout_url;
  } catch (err) {
    setStatus(err.message, "error");
  } finally {
    geojsonPayBtn.disabled = convertBtn.disabled = false;
  }
});

helpBtn.addEventListener("click", () => {
  helpText.classList.toggle("hidden");
});

handlePaymentReturn();
