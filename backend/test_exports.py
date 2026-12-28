"""Tests for GIS export formats (v1.4: GeoJSON). Run from backend/: python -m pytest"""
import json

import pandas as pd

from main import build_geojson


def make_frames():
    """A numeric DD frame plus its DMS-formatted output copy, like /convert builds."""
    df = pd.DataFrame({
        "Name": ["Helena", "Bozeman"],
        "Lat": [46.5891, 45.6770],
        "Lon": [-112.0391, -111.0429],
        "Notes": ["capital", float("nan")],
    })
    out_df = df.copy()
    out_df["Lat"] = ["46°35'20.76\"N", "45°40'37.20\"N"]
    out_df["Lon"] = ["112°02'20.76\"W", "111°02'34.44\"W"]
    return df, out_df


def geojson(df, out_df):
    """Run build_geojson on the frames and parse the result back into a dict."""
    return json.loads(build_geojson(df, out_df, "Lat", "Lon"))


def test_geojson_points():
    """A FeatureCollection with one Point per row, in [lon, lat] decimal degrees."""
    data = geojson(*make_frames())
    assert data["type"] == "FeatureCollection"
    assert len(data["features"]) == 2
    assert data["features"][0]["geometry"] == {
        "type": "Point", "coordinates": [-112.0391, 46.5891]}


def test_geojson_properties():
    """Every column is kept as a property, with lat/lon in the chosen DMS format."""
    props = geojson(*make_frames())["features"][0]["properties"]
    assert set(props) == {"Name", "Lat", "Lon", "Notes"}
    assert props["Name"] == "Helena"
    assert props["Lat"] == "46°35'20.76\"N"


def test_geojson_missing_values_become_null():
    """Blank cells (NaN) are written as JSON null, which GIS tools accept."""
    data = geojson(*make_frames())
    assert data["features"][1]["properties"]["Notes"] is None


def test_geojson_excel_dates_serialize():
    """Excel dates become text instead of crashing the export."""
    df = pd.DataFrame({"Lat": [1.5], "Lon": [2.5],
                       "When": [pd.Timestamp("2026-01-02")]})
    props = geojson(df, df)["features"][0]["properties"]
    assert props["When"].startswith("2026-01-02")
