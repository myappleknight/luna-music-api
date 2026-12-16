"""Weekly drop-folder import, following the year plan.

How it works
  1. Put new WAV files (e.g. from Suno) into  <music-dir>/inbox/
       - loose files go to the next week in the year plan that still needs tracks
       - or put them in a subfolder named by the week's Monday, e.g. inbox/2027-01-04/, to pick the week yourself
  2. This script, for each file:
       gives it the next code (NM-RLX-258 …), reads length, BPM and Camelot key,
       makes the 25 s preview, applies that week's theme / context / moods / tags from the plan,
       uploads WAV + preview to the private R2 bucket and upserts the track into D1
       with publish_at = that week's Monday 00:00 Taiwan time.
  3. The API hides a track until its publish_at, so you can upload weeks ahead
     and every Monday the new tracks appear by themselves.
  4. Processed files move to wav/ and preview/; elh_catalog.csv is updated,
     including a suggested YouTube time (same Monday 20:00 / 20:30 / 21:00 Taiwan time).
  target_count in the plan is a maximum: extra loose files roll into the following weeks.

  python scripts/weekly_publish.py --music-dir "C:/Users/myapp/Downloads/Takeout"           # dry run (shows what it would do)
  python scripts/weekly_publish.py --music-dir "C:/Users/myapp/Downloads/Takeout" --apply   # do it
"""
from __future__ import annotations

import argparse
import csv
import re
import shutil
import sys
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from elh_common import (  # noqa: E402
    Track, analyze_bpm_key, duration_class, load_dotenv, make_preview, next_code, preview_key, probe_seconds,
    r2_client, run_d1, tool, upload, upsert_sql, wav_key,
)

TAIPEI = timezone(timedelta(hours=8))
AUDIO = (".wav",)


def publish_at(week_start: str) -> str:
    d = datetime.fromisoformat(week_start).replace(tzinfo=TAIPEI)
    return d.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


YT_SLOTS = ["20:00", "20:30", "21:00"]


def youtube_time(week_start: str, slot: int) -> str:
    """Suggested YouTube release (Taiwan time): the same Monday at 20:00 / 20:30 / 21:00 by order in the week."""
    return f"{week_start} {YT_SLOTS[slot] if slot < len(YT_SLOTS) else YT_SLOTS[-1]}"


def load_plan(path: Path) -> list[dict]:
    plan = list(csv.DictReader(open(path, encoding="utf-8-sig")))
    for w in plan:
        date.fromisoformat(w["week_start"])  # validate
        w["target_count"] = int(w.get("target_count") or 5)
    return sorted(plan, key=lambda w: w["week_start"])


def load_catalog(path: Path) -> list[dict]:
    return list(csv.DictReader(open(path, encoding="utf-8-sig"))) if path.exists() else []


def clean_title(stem: str) -> tuple[str, str]:
    t = re.sub(r"\s*\(\d+\)$", "", stem).replace("_", " ").strip()
    return ("", t) if t.isascii() else (t, "")


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--music-dir", required=True, type=Path)
    ap.add_argument("--plan", type=Path, default=Path(__file__).resolve().parent.parent / "schedule" / "year-plan.csv")
    ap.add_argument("--prefix", default="NM-RLX", help="code prefix for new tracks")
    ap.add_argument("--apply", action="store_true", help="upload and write to D1 (default: dry run)")
    args = ap.parse_args()

    load_dotenv(Path(__file__).resolve().parent / ".env")
    music = args.music_dir
    inbox = music / "inbox"
    plan = load_plan(args.plan)
    catalog_path = music / "elh_catalog.csv"
    catalog = load_catalog(catalog_path)
    codes = [c["code"] for c in catalog]

    per_week: dict[str, int] = {}
    for c in catalog:
        if c.get("theme_week"):
            per_week[c["theme_week"]] = per_week.get(c["theme_week"], 0) + 1

    today = date.today().isoformat()
    by_start = {w["week_start"]: w for w in plan}

    def next_open_week() -> dict:
        for w in plan:
            if w["week_start"] >= today and per_week.get(w["week_start"], 0) < w["target_count"]:
                return w
        raise SystemExit("年度主題表裡已經沒有還缺曲子的週次了，請在 year-plan.csv 加新的週次")

    files: list[tuple[Path, dict]] = []
    if not inbox.exists():
        inbox.mkdir(parents=True)
    for p in sorted(inbox.rglob("*")):
        if p.suffix.lower() not in AUDIO:
            continue
        if p.parent != inbox:
            week = by_start.get(p.parent.name)
            if not week:
                print(f"! {p.parent.name} 不在年度主題表裡，略過 {p.name}")
                continue
            if per_week.get(week["week_start"], 0) >= week["target_count"]:
                print(f"! {week['week_start']} 已達上限 {week['target_count']} 首，略過 {p.name}")
                continue
        else:
            week = next_open_week()
        slot = per_week.get(week["week_start"], 0)
        per_week[week["week_start"]] = slot + 1
        files.append((p, week, slot))

    if not files:
        print("inbox 裡沒有新的 WAV")
        return

    ffmpeg, ffprobe = tool("ffmpeg", music), tool("ffprobe", music)
    client = r2_client() if args.apply else None
    sql, new_rows = [], []
    for path, week, slot in files:
        code = next_code(codes, args.prefix)
        codes.append(code)
        length = probe_seconds(path, ffprobe)
        bpm, key = analyze_bpm_key(path)
        zh, en = clean_title(path.stem)
        t = Track(
            code=code, title_zh=zh, title_en=en, bpm=bpm, musical_key=key,
            energy=int(week["energy"]) if week.get("energy") else None,
            length_sec=length, duration_class=duration_class(length),
            primary_context=week.get("primary_context", ""), theme=week.get("theme_en") or week.get("theme_zh", ""),
            moods=week.get("moods", ""), instruments=week.get("instruments", ""), usage=week.get("usage", ""),
            tags=week.get("tags", ""), keywords=week.get("keywords", ""),
            publish_at=publish_at(week["week_start"]),
        )
        yt = youtube_time(week["week_start"], slot)
        print(f"{path.name} → {code} · 週 {week['week_start']} {week.get('theme_zh', '')} · {length}s · BPM {bpm} · {key} · YT {yt}")
        if not args.apply:
            continue
        wav_dst = music / "wav" / f"{code}.wav"
        prev_dst = music / "preview" / f"{code}-preview.mp3"
        make_preview(path, prev_dst, ffmpeg, length)
        upload(client, path, wav_key(code), "audio/wav")
        upload(client, prev_dst, preview_key(code), "audio/mpeg")
        sql.append(upsert_sql(t))
        shutil.move(str(path), wav_dst)
        new_rows.append([code, zh, en, t.primary_context, t.theme, "active", t.publish_at, week["week_start"], yt])

    if not args.apply:
        print("（試跑，沒有上傳。確認無誤後加 --apply）")
        return

    run_d1(sql)
    header = ["code", "title_zh", "title_en", "primary_context", "theme", "status", "publish_at", "theme_week", "youtube_at"]
    write_header = not catalog_path.exists()
    if catalog and "youtube_at" not in catalog[0]:
        # upgrade the catalog file written by import_existing.py
        with open(catalog_path, "w", newline="", encoding="utf-8-sig") as f:
            w = csv.writer(f)
            w.writerow(header)
            for c in catalog:
                w.writerow([c.get(h, "") for h in header])
    with open(catalog_path, "a", newline="", encoding="utf-8-sig") as f:
        w = csv.writer(f)
        if write_header:
            w.writerow(header)
        w.writerows(new_rows)
    print(f"完成：{len(new_rows)} 首已上傳，會在各自的週一自動上架")


if __name__ == "__main__":
    main()
