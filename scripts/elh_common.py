"""Shared helpers for the ELH catalog scripts (run on the PC that holds the music files).

Settings come from environment variables or a .env file next to the scripts:
  R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY   Cloudflare R2 API token (Object Read & Write)
  R2_BUCKET            default: elh-music-private
  D1_DATABASE          default: elh-music
  FFMPEG / FFPROBE     default: ffmpeg / ffprobe on PATH (or the .exe next to the music folder)
"""
from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
import tempfile
from dataclasses import dataclass, field
from pathlib import Path

ARTIST = "ELH"
PREVIEW_SECONDS = 25


def load_dotenv(path: Path) -> None:
    if not path.exists():
        return
    for line in path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        os.environ.setdefault(k.strip(), v.strip().strip('"').strip("'"))


def env(name: str, default: str = "") -> str:
    return os.environ.get(name, default).strip()


def tool(name: str, music_dir: Path | None = None) -> str:
    explicit = env(name.upper())
    if explicit:
        return explicit
    if music_dir:
        exe = music_dir / f"{name}.exe"
        if exe.exists():
            return str(exe)
    found = shutil.which(name)
    if not found:
        raise SystemExit(f"找不到 {name}，請安裝或設定 {name.upper()} 環境變數")
    return found


# ---------------------------------------------------------------- audio

def probe_seconds(path: Path, ffprobe: str) -> int | None:
    out = subprocess.run(
        [ffprobe, "-v", "error", "-show_entries", "format=duration", "-of", "json", str(path)],
        capture_output=True, text=True,
    )
    try:
        return round(float(json.loads(out.stdout)["format"]["duration"]))
    except (KeyError, ValueError, json.JSONDecodeError):
        return None


def make_preview(src: Path, dst: Path, ffmpeg: str, length: int | None) -> None:
    """25-second MP3 preview from about a third into the track, with fades."""
    start = max(0, int((length or 90) / 3) - 5)
    dst.parent.mkdir(parents=True, exist_ok=True)
    subprocess.run(
        [ffmpeg, "-y", "-v", "error", "-ss", str(start), "-t", str(PREVIEW_SECONDS), "-i", str(src),
         "-af", f"afade=t=in:d=1,afade=t=out:st={PREVIEW_SECONDS - 2}:d=2",
         "-codec:a", "libmp3lame", "-b:a", "128k", str(dst)],
        check=True,
    )


CAMELOT = {
    ("C", "major"): "8B", ("G", "major"): "9B", ("D", "major"): "10B", ("A", "major"): "11B",
    ("E", "major"): "12B", ("B", "major"): "1B", ("F#", "major"): "2B", ("C#", "major"): "3B",
    ("G#", "major"): "4B", ("D#", "major"): "5B", ("A#", "major"): "6B", ("F", "major"): "7B",
    ("A", "minor"): "8A", ("E", "minor"): "9A", ("B", "minor"): "10A", ("F#", "minor"): "11A",
    ("C#", "minor"): "12A", ("G#", "minor"): "1A", ("D#", "minor"): "2A", ("A#", "minor"): "3A",
    ("F", "minor"): "4A", ("C", "minor"): "5A", ("G", "minor"): "6A", ("D", "minor"): "7A",
}


def analyze_bpm_key(path: Path) -> tuple[int | None, str | None]:
    """BPM and Camelot key with librosa, if it is installed (pip install librosa). Otherwise (None, None)."""
    try:
        import librosa  # type: ignore
        import numpy as np  # type: ignore
    except ImportError:
        return None, None
    y, sr = librosa.load(str(path), sr=22050, mono=True, duration=180)
    tempo, _ = librosa.beat.beat_track(y=y, sr=sr)
    chroma = librosa.feature.chroma_cqt(y=y, sr=sr).mean(axis=1)
    names = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]
    major = np.array([6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88])
    minor = np.array([6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17])
    best = max(
        ((np.corrcoef(np.roll(prof, i), chroma)[0, 1], names[i], mode)
         for mode, prof in (("major", major), ("minor", minor)) for i in range(12)),
    )
    return int(round(float(np.atleast_1d(tempo)[0]))), CAMELOT.get((best[1], best[2]))


def duration_class(sec: int | None) -> str:
    if not sec:
        return ""
    if sec < 180:
        return "Short (<3 min)"
    if sec < 360:
        return "Standard (3–6 min)"
    if sec < 600:
        return "Long (6–10 min)"
    return "Extended (10+ min)"


# ---------------------------------------------------------------- R2

def r2_client():
    import boto3  # type: ignore

    account = env("R2_ACCOUNT_ID")
    endpoint = env("R2_ENDPOINT_URL") or f"https://{account}.r2.cloudflarestorage.com"
    if not (account or env("R2_ENDPOINT_URL")) or not env("R2_ACCESS_KEY_ID"):
        raise SystemExit("請在 .env 設定 R2_ACCOUNT_ID、R2_ACCESS_KEY_ID、R2_SECRET_ACCESS_KEY")
    return boto3.client(
        "s3", endpoint_url=endpoint, region_name="auto",
        aws_access_key_id=env("R2_ACCESS_KEY_ID"), aws_secret_access_key=env("R2_SECRET_ACCESS_KEY"),
    )


def upload(client, path: Path, key: str, content_type: str) -> None:
    client.upload_file(str(path), env("R2_BUCKET", "elh-music-private"), key,
                       ExtraArgs={"ContentType": content_type})


def wav_key(code: str) -> str:
    return f"tracks/{code}/{code}.wav"


def preview_key(code: str) -> str:
    return f"tracks/{code}/{code}-preview.mp3"


# ---------------------------------------------------------------- D1

@dataclass
class Track:
    code: str
    title_zh: str = ""
    title_en: str = ""
    bpm: int | None = None
    musical_key: str | None = None
    energy: int | None = None
    length_sec: int | None = None
    duration_class: str = ""
    primary_context: str = ""
    theme: str = ""
    moods: str = ""
    instruments: str = ""
    usage: str = ""
    tags: str = ""
    keywords: str = ""
    status: str = "active"
    publish_at: str = ""
    artist: str = ARTIST
    ai_generated: int = 1
    extra: dict = field(default_factory=dict)


def sql_value(v) -> str:
    if v is None or v == "":
        return "NULL"
    if isinstance(v, (int, float)):
        return str(v)
    return "'" + str(v).replace("'", "''") + "'"


TEXT_NOT_NULL = {"title_zh", "title_en", "moods", "instruments", "usage", "tags", "keywords"}


def upsert_sql(t: Track) -> str:
    cols = {
        "code": t.code, "title_zh": t.title_zh, "title_en": t.title_en, "artist": t.artist, "bpm": t.bpm,
        "musical_key": t.musical_key, "energy": t.energy, "length_sec": t.length_sec,
        "duration_class": t.duration_class, "primary_context": t.primary_context, "theme": t.theme,
        "moods": t.moods, "instruments": t.instruments, "usage": t.usage, "tags": t.tags,
        "keywords": t.keywords, "ai_generated": t.ai_generated, "wav_key": wav_key(t.code),
        "preview_key": preview_key(t.code), "status": t.status, "publish_at": t.publish_at,
    }
    values = [("''" if (k in TEXT_NOT_NULL and (v is None or v == "")) else sql_value(v)) for k, v in cols.items()]
    updates = ", ".join(f"{k}=excluded.{k}" for k in cols if k != "code")
    return (f"INSERT INTO tracks ({', '.join(cols)}) VALUES ({', '.join(values)}) "
            f"ON CONFLICT(code) DO UPDATE SET {updates};")


def run_d1(sql_lines: list[str], remote: bool = True) -> None:
    """Execute SQL against D1 with wrangler (needs `npx wrangler login` once)."""
    with tempfile.NamedTemporaryFile("w", suffix=".sql", delete=False, encoding="utf-8") as f:
        f.write("\n".join(sql_lines) + "\n")
        path = f.name
    repo = Path(__file__).resolve().parent.parent
    cmd = ["npx", "wrangler", "d1", "execute", env("D1_DATABASE", "elh-music"),
           "--remote" if remote else "--local", "--file", path, "--yes"]
    subprocess.run(cmd, check=True, cwd=repo, shell=os.name == "nt")
    os.unlink(path)


CODE_RE = re.compile(r"^([A-Z]+-[A-Z]+)-(\d{3,})$")


def next_code(existing: list[str], prefix: str) -> str:
    nums = [int(m.group(2)) for c in existing if (m := CODE_RE.match(c)) and m.group(1) == prefix]
    return f"{prefix}-{(max(nums) + 1 if nums else 1):03d}"
