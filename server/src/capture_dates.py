"""Use the local snapshot only when it agrees with the signed-in DSM album."""
import json
import sqlite3
import sys
import tomllib
from pathlib import Path
from urllib.parse import urlsplit

data = Path("/home/don/repos/synopticon/data")

def catalog(request):
    with (data / "config.toml").open("rb") as config:
        host = urlsplit(tomllib.load(config)["nas"]["url"]).hostname
    if host != request["nas_host"] or not request["live"]:
        return None
    key = request["space"], request["person"]
    with sqlite3.connect((data / "synopticon.db").as_uri() + "?mode=ro", uri=True) as db:
        db.execute("BEGIN")
        person = db.execute("SELECT item_count,synced_at FROM persons WHERE space=? AND id=? AND deleted=0", key).fetchone()
        if not person:
            return None
        rows = db.execute("""
            SELECT p.id,p.filename,p.time,p.unit_id,p.cache_key FROM person_photos m
            JOIN photos p ON p.space=m.space AND p.id=m.photo_id
            WHERE m.space=? AND m.person_id=? AND m.source='synology' AND p.deleted=0
              AND p.type IN ('photo','live','motion_photo','photo360')
            ORDER BY p.time,p.id
        """, key).fetchall()
    if len(rows) != (request["expected"] if request["expected"] is not None else person[0]):
        return None
    if any(not stamp or not cache for _, _, stamp, _, cache in rows):
        return None
    items = {i:dict(id=i,filename=name,time=stamp,additional=dict(thumbnail=dict(unit_id=unit or i,cache_key=cache)))
             for i,name,stamp,unit,cache in rows}
    for live in request["live"]:
        item = items.get(live["id"])
        if not item or (live.get("filename"),live.get("time")) != (item["filename"],item["time"]):
            return None
        if str(live.get("additional",{}).get("thumbnail",{}).get("cache_key")) != str(item["additional"]["thumbnail"]["cache_key"]):
            return None
        item["additional"] = live["additional"]
    return dict(indexed=True, synced=person[1], list=list(items.values()))

try:
    print(json.dumps(catalog(json.load(sys.stdin))))
except (OSError, sqlite3.Error, KeyError, ValueError, TypeError):
    print("null")
