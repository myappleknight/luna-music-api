"""
Luna Music License API v1
可直接作為「AI 可自動下單購買音樂授權」的後端 API 第一版。

安裝：
    pip install fastapi uvicorn pydantic

啟動：
    uvicorn luna_music_license_api_v1:app --host 0.0.0.0 --port 8000 --reload

瀏覽 API 文件：
    http://127.0.0.1:8000/docs

第一版功能：
    1. 建立/查詢音樂曲目
    2. AI 建立授權訂單
    3. 產生 checkout_url
    4. 模擬付款完成 webhook
    5. 自動產生 license_id
    6. 查驗授權
    7. 提供 /license.json 給 AI 讀取

注意：
    這版先使用 SQLite，避免一開始太重。
    之後可再接綠界、Stripe、WooCommerce、Email 寄送、PDF 授權書。
"""

from __future__ import annotations

import sqlite3
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import List, Optional

from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, EmailStr, Field


# ==============================
# 基本設定
# ==============================

APP_NAME = "Luna Music License API"
API_VERSION = "1.0"
BASE_URL = "https://luna-music-api.onrender.com"  # TODO: 換成你的正式網域，例如 https://easylifehub.net
DB_PATH = Path(__file__).with_name("luna_music_license.sqlite3")

app = FastAPI(
    title=APP_NAME,
    version=API_VERSION,
    description="AI agent ready music licensing checkout API.",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],  # 正式上線後建議改成你的網域
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# ==============================
# 資料模型
# ==============================

class TrackCreate(BaseModel):
    track_id: str = Field(..., examples=["quiet-midnight-piano"])
    title: str = Field(..., examples=["Quiet Midnight Piano"])
    mood: List[str] = Field(default_factory=list, examples=[["sad", "calm", "night"]])
    genre: str = Field(default="instrumental", examples=["piano"])
    duration_seconds: int = Field(default=120, ge=1)
    preview_url: str = Field(..., examples=["https://example.com/audio/quiet-midnight-piano-preview.mp3"])
    download_url: str = Field(..., examples=["https://example.com/private/audio/quiet-midnight-piano.wav"])
    price_usd: float = Field(default=1.0, ge=0)
    license_type: str = Field(default="single_track_commercial")
    is_active: bool = True


class TrackOut(BaseModel):
    track_id: str
    title: str
    mood: List[str]
    genre: str
    duration_seconds: int
    preview_url: str
    price_usd: float
    license_type: str
    is_active: bool


class OrderCreate(BaseModel):
    track_id: str = Field(..., examples=["quiet-midnight-piano"])
    license_type: str = Field(default="single_track_commercial")
    buyer_type: str = Field(default="ai_agent", examples=["ai_agent", "human", "company"])
    buyer_email: EmailStr
    project_name: str = Field(..., examples=["automated_youtube_video"])
    usage: List[str] = Field(default_factory=list, examples=[["youtube", "podcast", "website"]])
    callback_url: Optional[str] = None


class OrderOut(BaseModel):
    order_id: str
    status: str
    track_id: str
    amount_usd: float
    checkout_url: str
    license_preview_url: str
    created_at: str


class PaymentWebhook(BaseModel):
    order_id: str
    payment_status: str = Field(..., examples=["paid", "failed"])
    payment_provider: str = Field(default="manual_test", examples=["ecpay", "stripe", "paypal", "manual_test"])
    transaction_id: Optional[str] = None


class LicenseOut(BaseModel):
    license_id: str
    order_id: str
    track_id: str
    buyer_email: str
    license_type: str
    usage: List[str]
    status: str
    issued_at: str
    download_url: Optional[str] = None
    terms_url: str


# ==============================
# DB 工具
# ==============================

def db() -> sqlite3.Connection:
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def init_db() -> None:
    with db() as conn:
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS tracks (
                track_id TEXT PRIMARY KEY,
                title TEXT NOT NULL,
                mood TEXT NOT NULL,
                genre TEXT NOT NULL,
                duration_seconds INTEGER NOT NULL,
                preview_url TEXT NOT NULL,
                download_url TEXT NOT NULL,
                price_usd REAL NOT NULL,
                license_type TEXT NOT NULL,
                is_active INTEGER NOT NULL DEFAULT 1,
                created_at TEXT NOT NULL
            )
            """
        )
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS orders (
                order_id TEXT PRIMARY KEY,
                track_id TEXT NOT NULL,
                license_type TEXT NOT NULL,
                buyer_type TEXT NOT NULL,
                buyer_email TEXT NOT NULL,
                project_name TEXT NOT NULL,
                usage TEXT NOT NULL,
                callback_url TEXT,
                amount_usd REAL NOT NULL,
                status TEXT NOT NULL,
                checkout_url TEXT NOT NULL,
                created_at TEXT NOT NULL,
                paid_at TEXT,
                payment_provider TEXT,
                transaction_id TEXT,
                FOREIGN KEY(track_id) REFERENCES tracks(track_id)
            )
            """
        )
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS licenses (
                license_id TEXT PRIMARY KEY,
                order_id TEXT NOT NULL UNIQUE,
                track_id TEXT NOT NULL,
                buyer_email TEXT NOT NULL,
                license_type TEXT NOT NULL,
                usage TEXT NOT NULL,
                status TEXT NOT NULL,
                issued_at TEXT NOT NULL,
                terms_url TEXT NOT NULL,
                FOREIGN KEY(order_id) REFERENCES orders(order_id),
                FOREIGN KEY(track_id) REFERENCES tracks(track_id)
            )
            """
        )


@app.on_event("startup")
def startup() -> None:
    init_db()
    seed_demo_track()


def seed_demo_track() -> None:
    """第一次啟動時自動塞一首測試曲目。"""
    with db() as conn:
        exists = conn.execute(
            "SELECT track_id FROM tracks WHERE track_id = ?",
            ("quiet-midnight-piano",),
        ).fetchone()
        if exists:
            return

        conn.execute(
            """
            INSERT INTO tracks (
                track_id, title, mood, genre, duration_seconds,
                preview_url, download_url, price_usd, license_type,
                is_active, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                "quiet-midnight-piano",
                "Quiet Midnight Piano",
                "sad,calm,night,piano",
                "piano",
                150,
                f"{BASE_URL}/audio/quiet-midnight-piano-preview.mp3",
                f"{BASE_URL}/downloads/quiet-midnight-piano.wav",
                1.0,
                "single_track_commercial",
                1,
                now_iso(),
            ),
        )


def row_to_track(row: sqlite3.Row) -> TrackOut:
    return TrackOut(
        track_id=row["track_id"],
        title=row["title"],
        mood=[x.strip() for x in row["mood"].split(",") if x.strip()],
        genre=row["genre"],
        duration_seconds=row["duration_seconds"],
        preview_url=row["preview_url"],
        price_usd=row["price_usd"],
        license_type=row["license_type"],
        is_active=bool(row["is_active"]),
    )


def get_track_or_404(track_id: str) -> sqlite3.Row:
    with db() as conn:
        row = conn.execute(
            "SELECT * FROM tracks WHERE track_id = ? AND is_active = 1",
            (track_id,),
        ).fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="Track not found or inactive")
    return row


# ==============================
# 公開 API
# ==============================

@app.get("/")
def root():
    return {
        "service": APP_NAME,
        "api_version": API_VERSION,
        "status": "ok",
        "docs": f"{BASE_URL}/docs",
        "license_json": f"{BASE_URL}/license.json",
        "tracks_endpoint": f"{BASE_URL}/api/tracks",
        "order_endpoint": f"{BASE_URL}/api/order",
    }


@app.get("/license.json")
def license_json():
    """給 AI agent / 搜尋引擎 / 採購機器人讀的機器可讀授權入口。"""
    return {
        "service": APP_NAME,
        "api_version": API_VERSION,
        "purpose": "purchase_music_license",
        "machine_readable": True,
        "currency": "USD",
        "order_endpoint": f"{BASE_URL}/api/order",
        "tracks_endpoint": f"{BASE_URL}/api/tracks",
        "verify_endpoint": f"{BASE_URL}/api/license/verify/{{license_id}}",
        "payment_methods": ["ecpay", "stripe", "paypal", "manual_test"],
        "default_license_types": [
            {
                "license_type": "single_track_commercial",
                "price_usd": 1.0,
                "allowed_usage": ["youtube", "podcast", "website", "commercial_video", "short_video", "game", "app"],
                "restrictions": [
                    "Do not resell the raw music file.",
                    "Do not claim authorship of the original music.",
                    "Do not train music generation models without a separate agreement."
                ]
            },
            {
                "license_type": "monthly_ai_access",
                "price_usd": 1.0,
                "allowed_usage": ["ai_video_pipeline", "automated_content", "website_background_music"],
                "restrictions": [
                    "No standalone resale.",
                    "No model training unless separately licensed."
                ]
            }
        ],
        "order_request_schema": {
            "track_id": "string",
            "license_type": "single_track_commercial",
            "buyer_type": "ai_agent | human | company",
            "buyer_email": "email",
            "project_name": "string",
            "usage": ["youtube", "podcast", "website"],
            "callback_url": "optional webhook URL"
        },
        "order_response_schema": {
            "order_id": "string",
            "status": "pending_payment",
            "checkout_url": "string",
            "license_preview_url": "string",
            "amount_usd": "number"
        }
    }


@app.post("/api/tracks", response_model=TrackOut)
def create_track(track: TrackCreate):
    """後台新增曲目用。之後可加 API KEY 保護。"""
    init_db()
    with db() as conn:
        exists = conn.execute(
            "SELECT track_id FROM tracks WHERE track_id = ?",
            (track.track_id,),
        ).fetchone()
        if exists:
            raise HTTPException(status_code=409, detail="track_id already exists")

        conn.execute(
            """
            INSERT INTO tracks (
                track_id, title, mood, genre, duration_seconds,
                preview_url, download_url, price_usd, license_type,
                is_active, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                track.track_id,
                track.title,
                ",".join(track.mood),
                track.genre,
                track.duration_seconds,
                track.preview_url,
                track.download_url,
                track.price_usd,
                track.license_type,
                1 if track.is_active else 0,
                now_iso(),
            ),
        )

    return TrackOut(
        track_id=track.track_id,
        title=track.title,
        mood=track.mood,
        genre=track.genre,
        duration_seconds=track.duration_seconds,
        preview_url=track.preview_url,
        price_usd=track.price_usd,
        license_type=track.license_type,
        is_active=track.is_active,
    )


@app.get("/api/tracks", response_model=List[TrackOut])
def list_tracks(
    mood: Optional[str] = Query(default=None, description="例如 sad / calm / piano"),
    genre: Optional[str] = Query(default=None, description="例如 piano / lofi / cinematic"),
):
    """AI 查詢曲庫。"""
    init_db()
    sql = "SELECT * FROM tracks WHERE is_active = 1"
    params = []

    if mood:
        sql += " AND mood LIKE ?"
        params.append(f"%{mood}%")
    if genre:
        sql += " AND genre LIKE ?"
        params.append(f"%{genre}%")

    sql += " ORDER BY created_at DESC"

    with db() as conn:
        rows = conn.execute(sql, params).fetchall()

    return [row_to_track(row) for row in rows]


@app.get("/api/tracks/{track_id}", response_model=TrackOut)
def get_track(track_id: str):
    row = get_track_or_404(track_id)
    return row_to_track(row)


@app.post("/api/order", response_model=OrderOut)
def create_order(payload: OrderCreate):
    """AI / 人類 都可呼叫此端點建立授權訂單。"""
    init_db()
    track = get_track_or_404(payload.track_id)

    order_id = "LM-" + datetime.now().strftime("%Y%m%d") + "-" + uuid.uuid4().hex[:8].upper()
    amount_usd = float(track["price_usd"])

    # 第一版先產生站內 checkout URL。
    # 之後這裡可以改成呼叫綠界/Stripe 產生真正付款網址。
    checkout_url = f"{BASE_URL}/checkout/{order_id}"
    license_preview_url = f"{BASE_URL}/license-preview/{order_id}"

    with db() as conn:
        conn.execute(
            """
            INSERT INTO orders (
                order_id, track_id, license_type, buyer_type, buyer_email,
                project_name, usage, callback_url, amount_usd, status,
                checkout_url, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                order_id,
                payload.track_id,
                payload.license_type,
                payload.buyer_type,
                payload.buyer_email,
                payload.project_name,
                ",".join(payload.usage),
                payload.callback_url,
                amount_usd,
                "pending_payment",
                checkout_url,
                now_iso(),
            ),
        )

    return OrderOut(
        order_id=order_id,
        status="pending_payment",
        track_id=payload.track_id,
        amount_usd=amount_usd,
        checkout_url=checkout_url,
        license_preview_url=license_preview_url,
        created_at=now_iso(),
    )


@app.get("/api/order/{order_id}")
def get_order(order_id: str):
    with db() as conn:
        row = conn.execute("SELECT * FROM orders WHERE order_id = ?", (order_id,)).fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="Order not found")
    return dict(row)


@app.post("/api/payment/webhook")
def payment_webhook(payload: PaymentWebhook):
    """
    付款完成通知。

    第一版可手動測試：
    POST /api/payment/webhook
    {
      "order_id": "LM-xxxx",
      "payment_status": "paid",
      "payment_provider": "manual_test",
      "transaction_id": "TEST123"
    }

    之後接綠界時，把綠界付款成功通知轉成這個內部格式即可。
    """
    init_db()

    with db() as conn:
        order = conn.execute(
            "SELECT * FROM orders WHERE order_id = ?",
            (payload.order_id,),
        ).fetchone()

        if not order:
            raise HTTPException(status_code=404, detail="Order not found")

        if payload.payment_status != "paid":
            conn.execute(
                "UPDATE orders SET status = ?, payment_provider = ?, transaction_id = ? WHERE order_id = ?",
                ("payment_failed", payload.payment_provider, payload.transaction_id, payload.order_id),
            )
            return {"ok": True, "status": "payment_failed"}

        conn.execute(
            """
            UPDATE orders
            SET status = ?, paid_at = ?, payment_provider = ?, transaction_id = ?
            WHERE order_id = ?
            """,
            ("paid", now_iso(), payload.payment_provider, payload.transaction_id, payload.order_id),
        )

        existing_license = conn.execute(
            "SELECT * FROM licenses WHERE order_id = ?",
            (payload.order_id,),
        ).fetchone()

        if existing_license:
            return {
                "ok": True,
                "status": "already_licensed",
                "license_id": existing_license["license_id"],
                "license_url": f"{BASE_URL}/api/license/{existing_license['license_id']}",
            }

        license_id = "LIC-" + uuid.uuid4().hex[:12].upper()
        terms_url = f"{BASE_URL}/music-license-terms"

        conn.execute(
            """
            INSERT INTO licenses (
                license_id, order_id, track_id, buyer_email, license_type,
                usage, status, issued_at, terms_url
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                license_id,
                order["order_id"],
                order["track_id"],
                order["buyer_email"],
                order["license_type"],
                order["usage"],
                "active",
                now_iso(),
                terms_url,
            ),
        )

    # TODO: 這裡可加 Email 寄送授權證明 / callback_url 回呼 AI agent
    return {
        "ok": True,
        "status": "licensed",
        "license_id": license_id,
        "license_url": f"{BASE_URL}/api/license/{license_id}",
        "verify_url": f"{BASE_URL}/api/license/verify/{license_id}",
    }


@app.get("/api/license/{license_id}", response_model=LicenseOut)
def get_license(license_id: str):
    with db() as conn:
        lic = conn.execute(
            "SELECT * FROM licenses WHERE license_id = ?",
            (license_id,),
        ).fetchone()

        if not lic:
            raise HTTPException(status_code=404, detail="License not found")

        track = conn.execute(
            "SELECT download_url FROM tracks WHERE track_id = ?",
            (lic["track_id"],),
        ).fetchone()

    return LicenseOut(
        license_id=lic["license_id"],
        order_id=lic["order_id"],
        track_id=lic["track_id"],
        buyer_email=lic["buyer_email"],
        license_type=lic["license_type"],
        usage=[x.strip() for x in lic["usage"].split(",") if x.strip()],
        status=lic["status"],
        issued_at=lic["issued_at"],
        download_url=track["download_url"] if track else None,
        terms_url=lic["terms_url"],
    )


@app.get("/api/license/verify/{license_id}")
def verify_license(license_id: str):
    """公開查驗授權，不回傳下載連結，只回傳授權是否有效。"""
    with db() as conn:
        lic = conn.execute(
            "SELECT * FROM licenses WHERE license_id = ?",
            (license_id,),
        ).fetchone()

    if not lic:
        return {
            "valid": False,
            "license_id": license_id,
            "status": "not_found",
        }

    return {
        "valid": lic["status"] == "active",
        "license_id": lic["license_id"],
        "track_id": lic["track_id"],
        "license_type": lic["license_type"],
        "usage": [x.strip() for x in lic["usage"].split(",") if x.strip()],
        "status": lic["status"],
        "issued_at": lic["issued_at"],
        "terms_url": lic["terms_url"],
    }


# ==============================
# 本機快速測試說明
# ==============================

"""
測試流程：

1. 啟動：
   uvicorn luna_music_license_api_v1:app --host 0.0.0.0 --port 8000 --reload

2. 查曲庫：
   GET http://127.0.0.1:8000/api/tracks

3. 建立訂單：
   POST http://127.0.0.1:8000/api/order
   Body:
   {
     "track_id": "quiet-midnight-piano",
     "license_type": "single_track_commercial",
     "buyer_type": "ai_agent",
     "buyer_email": "buyer@example.com",
     "project_name": "test_ai_video",
     "usage": ["youtube", "website"],
     "callback_url": "https://buyer.example.com/webhook"
   }

4. 模擬付款成功：
   POST http://127.0.0.1:8000/api/payment/webhook
   Body:
   {
     "order_id": "把剛剛回傳的 order_id 貼上",
     "payment_status": "paid",
     "payment_provider": "manual_test",
     "transaction_id": "TEST-001"
   }

5. 查授權：
   GET http://127.0.0.1:8000/api/license/LIC-xxxx

6. 公開查驗：
   GET http://127.0.0.1:8000/api/license/verify/LIC-xxxx
"""
