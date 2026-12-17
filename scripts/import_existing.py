"""One-time migration of the existing library (music_library.csv + wav/ + preview/) to the new private R2 bucket and D1.

  python scripts/import_existing.py --music-dir "C:/Users/myapp/Downloads/Takeout"            # dry run: writes seed/initial.sql only
  python scripts/import_existing.py --music-dir "C:/Users/myapp/Downloads/Takeout" --upload   # + upload files to R2
  python scripts/import_existing.py --music-dir "C:/Users/myapp/Downloads/Takeout" --upload --apply  # + write to D1

Files are stored under clean names (tracks/NM-RLX-001/NM-RLX-001.wav), without the YouTube id.
The artist is set to ELH for every track. Rows with empty metadata are imported as hidden.
"""
from __future__ import annotations

import argparse
import csv
import sys
from datetime import date
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from elh_common import (  # noqa: E402
    Track, duration_class, load_dotenv, preview_key, r2_client, run_d1, upload, upsert_sql, wav_key,
)


def find_file(folder: Path, code: str, suffixes: tuple[str, ...]) -> Path | None:
    for p in sorted(folder.glob(f"{code}*")):
        if p.suffix.lower() in suffixes:
            return p
    return None


def to_int(v: str) -> int | None:
    try:
        return int(float(v))
    except (TypeError, ValueError):
        return None


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--music-dir", required=True, type=Path)
    ap.add_argument("--csv", default="music_library.csv")
    ap.add_argument("--publish-at", default=date.today().isoformat() + "T00:00:00Z")
    ap.add_argument("--upload", action="store_true")
    ap.add_argument("--apply", action="store_true")
    args = ap.parse_args()

    load_dotenv(Path(__file__).resolve().parent / ".env")
    music = args.music_dir
    rows = list(csv.DictReader(open(music / args.csv, encoding="utf-8-sig")))
    client = r2_client() if args.upload else None

    sql, catalog, problems = [], [], []
    for r in rows:
        code = (r.get("CODE") or r.get("名稱") or "").strip()
        if not code:
            continue
        wav = find_file(music / "wav", code, (".wav",))
        prev = find_file(music / "preview", code, (".mp3",))
        if not wav or not prev:
            problems.append(f"{code}: missing {'wav' if not wav else 'preview'}")
            continue
        length = to_int(r.get("Length(sec)", ""))
        has_meta = bool(r.get("Status", "").strip())
        t = Track(
            code=code,
            title_zh=r.get("Title_Zh", "").strip(),
            title_en=r.get("Title_EN", "").strip(),
            bpm=to_int(r.get("BPM", "")),
            musical_key=(r.get("Key") or "").strip() or None,
            energy=to_int(r.get("Energy", "")),
            length_sec=length,
            duration_class=duration_class(length) or (r.get("Duration_Class") or "").strip(),
            primary_context=r.get("Primary_Context", "").strip(),
            moods=r.get("Mood", "").strip(),
            instruments=r.get("Instrument", "").strip(),
            usage=r.get("Usage", "").strip(),
            tags=r.get("tags", "").strip(),
            keywords=r.get("Keywords", "").strip(),
            status="active" if has_meta else "hidden",
            publish_at=args.publish_at,
        )
        if not has_meta:
            problems.append(f"{code}: metadata empty, imported as hidden")
        if client:
            upload(client, wav, wav_key(code), "audio/wav")
            upload(client, prev, preview_key(code), "audio/mpeg")
            print(f"uploaded {code}")
        sql.append(upsert_sql(t))
        catalog.append(t)

    out = Path(__file__).resolve().parent.parent / "seed"
    out.mkdir(exist_ok=True)
    (out / "initial.sql").write_text("\n".join(sql) + "\n", encoding="utf-8")
    with open(music / "elh_catalog.csv", "w", newline="", encoding="utf-8-sig") as f:
        w = csv.writer(f)
        w.writerow(["code", "title_zh", "title_en", "primary_context", "theme", "status", "publish_at", "theme_week", "youtube_at"])
        for t in catalog:
            w.writerow([t.code, t.title_zh, t.title_en, t.primary_context, t.theme, t.status, t.publish_at, "", ""])
    print(f"{len(sql)} tracks → seed/initial.sql, elh_catalog.csv")
    for p in problems:
        print("  !", p)
    if args.apply:
        run_d1(sql)
        print("D1 updated")


if __name__ == "__main__":
    main()
