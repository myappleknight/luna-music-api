"""
Luna Music License API v3 - ECPay + Order Result Page

這是完整覆蓋版 main.py。
請直接用它覆蓋 GitHub repo 裡的 main.py。

功能：
1. 3 首測試曲目 seed
2. 查詢曲庫 /api/tracks
3. 建立訂單 /api/order
4. 產生綠界付款頁 /checkout/{order_id}
5. 綠界付款成功背景通知 /api/ecpay/return
6. 綠界前台付款結果頁 /order-result/{order_id}
7. 付款成功後自動發 license_id
8. 顯示下載連結 download_url
9. 查授權 /api/license/{license_id}
10. 公開查驗 /api/license/verify/{license_id}
11. 手動測試付款 /api/payment/manual-test

Render Start Command:
    uvicorn main:app --host 0.0.0.0 --port $PORT

requirements.txt:
    fastapi
    uvicorn
    pydantic
    email-validator
    python-multipart

Render Environment Variables 建議：
    BASE_URL=https://luna-music-api.onrender.com
    ECPAY_MODE=test
    ECPAY_MERCHANT_ID=2000132
    ECPAY_HASH_KEY=5294y06JbISpM5x9
    ECPAY_HASH_IV=v77hoKGq4kWxNNIS
    CLIENT_BACK_URL=https://luna-music-api.onrender.com

注意：
- 上面是綠界測試商店資料，測試不會真的扣款。
- 正式收款時，要換成你自己的正式 MerchantID / HashKey / HashIV。
- Render 免費版 SQLite 不是永久資料庫，重新部署或休眠後資料可能消失。
"""

from __future__ import annotations

import hashlib
import os
import sqlite3
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import List, Optional
from urllib.parse import quote_plus

from fastapi import FastAPI, Form, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import HTMLResponse, PlainTextResponse
from pydantic import BaseModel, EmailStr, Field


# ==============================
# 基本設定
# ==============================

APP_NAME = "Luna Music License API"
API_VERSION = "3.0"

BASE_URL = os.getenv("BASE_URL", "https://luna-music-api.onrender.com").rstrip("/")
CLIENT_BACK_URL = os.getenv("CLIENT_BACK_URL", BASE_URL).rstrip("/")

ECPAY_MODE = os.getenv("ECPAY_MODE", "test").lower().strip()
ECPAY_MERCHANT_ID = os.getenv("ECPAY_MERCHANT_ID", "2000132")
ECPAY_HASH_KEY = os.getenv("ECPAY_HASH_KEY", "5294y06JbISpM5x9")
ECPAY_HASH_IV = os.getenv("ECPAY_HASH_IV", "v77hoKGq4kWxNNIS")

if ECPAY_MODE == "prod":
    ECPAY_AIO_URL = "https://payment.ecpay.com.tw/Cashier/AioCheckOut/V5"
else:
    ECPAY_AIO_URL = "https://payment-stage.ecpay.com.tw/Cashier/AioCheckOut/V5"

DB_PATH = Path(__file__).with_name("luna_music_license.sqlite3")

app = FastAPI(
    title=APP_NAME,
    version=API_VERSION,
    description="AI agent ready music licensing checkout API with ECPay payment flow.",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# ==============================
# 資料模型
# ==============================

class TrackCreate(BaseModel):
    track_id: str = Field(..., examples=["lofi-sleep-001"])
    title: str = Field(..., examples=["Lofi Sleep Night"])
    mood: List[str] = Field(default_factory=list, examples=[["lofi", "sleep", "calm"]])
    genre: str = Field(default="instrumental", examples=["lofi"])
    duration_seconds: int = Field(default=120, ge=1)
    preview_url: str = Field(..., examples=["https://easylifehub.net/audio/lofi-sleep-preview.mp3"])
    download_url: str = Field(..., examples=["https://easylifehub.net/audio/lofi-sleep-full.mp3"])
    price_usd: float = Field(default=1.0, ge=0)
    price_twd: int = Field(default=30, ge=1)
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
    price_twd: int
    license_type: str
    is_active: bool


class OrderCreate(BaseModel):
    track_id: str = Field(..., examples=["lofi-sleep-001"])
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
    amount_twd: int
    checkout_url: str
    license_preview_url: str
    created_at: str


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


def now_ecpay_trade_date() -> str:
    return datetime.now().strftime("%Y/%m/%d %H:%M:%S")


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
                price_twd INTEGER NOT NULL DEFAULT 30,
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
                merchant_trade_no TEXT UNIQUE,
                track_id TEXT NOT NULL,
                license_type TEXT NOT NULL,
                buyer_type TEXT NOT NULL,
                buyer_email TEXT NOT NULL,
                project_name TEXT NOT NULL,
                usage TEXT NOT NULL,
                callback_url TEXT,
                amount_twd INTEGER NOT NULL,
                status TEXT NOT NULL,
                checkout_url TEXT NOT NULL,
                created_at TEXT NOT NULL,
                paid_at TEXT,
                payment_provider TEXT,
                transaction_id TEXT,
                raw_payment_response TEXT,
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

        # 舊 DB 欄位補強
        track_columns = [r["name"] for r in conn.execute("PRAGMA table_info(tracks)").fetchall()]
        if "price_twd" not in track_columns:
            conn.execute("ALTER TABLE tracks ADD COLUMN price_twd INTEGER NOT NULL DEFAULT 30")

        order_columns = [r["name"] for r in conn.execute("PRAGMA table_info(orders)").fetchall()]
        if "merchant_trade_no" not in order_columns:
            conn.execute("ALTER TABLE orders ADD COLUMN merchant_trade_no TEXT")
        if "amount_twd" not in order_columns:
            conn.execute("ALTER TABLE orders ADD COLUMN amount_twd INTEGER NOT NULL DEFAULT 30")
        if "raw_payment_response" not in order_columns:
            conn.execute("ALTER TABLE orders ADD COLUMN raw_payment_response TEXT")


@app.on_event("startup")
def startup() -> None:
    init_db()
    seed_test_tracks()


# ==============================
# 測試曲庫
# ==============================

def seed_test_tracks() -> None:
    """第一次啟動時自動塞 3 首測試曲目。"""
    test_tracks = [
        {
            "track_id": "lofi-sleep-001",
            "title": "Lofi Sleep Night",
            "mood": "lofi,sleep,calm,night",
            "genre": "lofi",
            "duration_seconds": 180,
            "preview_url": "https://easylifehub.net/audio/lofi-sleep-preview.mp3",
            "download_url": "https://easylifehub.net/audio/lofi-sleep-full.mp3",
            "price_usd": 1.0,
            "price_twd": 30,
            "license_type": "single_track_commercial",
        },
        {
            "track_id": "sad-piano-001",
            "title": "Sad Piano Memories",
            "mood": "sad,piano,emotional,night",
            "genre": "piano",
            "duration_seconds": 150,
            "preview_url": "https://easylifehub.net/audio/sad-piano-preview.mp3",
            "download_url": "https://easylifehub.net/audio/sad-piano-full.mp3",
            "price_usd": 1.0,
            "price_twd": 30,
            "license_type": "single_track_commercial",
        },
        {
            "track_id": "healing-zen-001",
            "title": "Zen Healing Flute",
            "mood": "zen,healing,calm,meditation",
            "genre": "meditation",
            "duration_seconds": 200,
            "preview_url": "https://easylifehub.net/audio/zen-preview.mp3",
            "download_url": "https://easylifehub.net/audio/zen-full.mp3",
            "price_usd": 1.0,
            "price_twd": 30,
            "license_type": "single_track_commercial",
        },
    ]

    with db() as conn:
        for t in test_tracks:
            exists = conn.execute(
                "SELECT track_id FROM tracks WHERE track_id = ?",
                (t["track_id"],),
            ).fetchone()
            if exists:
                continue

            conn.execute(
                """
                INSERT INTO tracks (
                    track_id, title, mood, genre, duration_seconds,
                    preview_url, download_url, price_usd, price_twd,
                    license_type, is_active, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    t["track_id"],
                    t["title"],
                    t["mood"],
                    t["genre"],
                    t["duration_seconds"],
                    t["preview_url"],
                    t["download_url"],
                    t["price_usd"],
                    t["price_twd"],
                    t["license_type"],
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
        price_twd=row["price_twd"],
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
# ECPay CheckMacValue
# ==============================

def ecpay_urlencode(value: str) -> str:
    """綠界 CheckMacValue 專用 URL encode。"""
    encoded = quote_plus(str(value), safe="-_.!*()")
    encoded = encoded.lower()

    # 綠界規格常見替換
    replacements = {
        "%2d": "-",
        "%5f": "_",
        "%2e": ".",
        "%21": "!",
        "%2a": "*",
        "%28": "(",
        "%29": ")",
        "%20": "+",
    }
    for old, new in replacements.items():
        encoded = encoded.replace(old, new)
    return encoded


def generate_check_mac_value(params: dict) -> str:
    data = {k: v for k, v in params.items() if k != "CheckMacValue" and v is not None}
    sorted_items = sorted(data.items(), key=lambda x: x[0].lower())
    raw = "&".join([f"{k}={v}" for k, v in sorted_items])
    raw = f"HashKey={ECPAY_HASH_KEY}&{raw}&HashIV={ECPAY_HASH_IV}"
    encoded = ecpay_urlencode(raw)
    return hashlib.sha256(encoded.encode("utf-8")).hexdigest().upper()


def verify_ecpay_check_mac(params: dict) -> bool:
    received = str(params.get("CheckMacValue", "")).upper()
    expected = generate_check_mac_value(params)
    return received == expected


def make_merchant_trade_no() -> str:
    """
    綠界 MerchantTradeNo 最長 20 字，且只能英數。
    這裡用 L + 時間 + 隨機碼，避免超長與符號。
    """
    return "L" + datetime.now().strftime("%m%d%H%M%S") + uuid.uuid4().hex[:7].upper()


# ==============================
# 授權產生與查詢
# ==============================

def issue_license_for_order(order: sqlite3.Row, raw_payment_response: str = "") -> str:
    with db() as conn:
        existing = conn.execute(
            "SELECT license_id FROM licenses WHERE order_id = ?",
            (order["order_id"],),
        ).fetchone()
        if existing:
            return existing["license_id"]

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
        return license_id


def get_license_by_order_id(order_id: str):
    with db() as conn:
        lic = conn.execute(
            "SELECT * FROM licenses WHERE order_id = ?",
            (order_id,),
        ).fetchone()

        if not lic:
            return None, None

        track = conn.execute(
            "SELECT * FROM tracks WHERE track_id = ?",
            (lic["track_id"],),
        ).fetchone()

    return lic, track


# ==============================
# 基本 API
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
        "ecpay_mode": ECPAY_MODE,
    }


@app.head("/")
def root_head():
    """避免 Render 健康檢查 HEAD / 顯示 405。"""
    return PlainTextResponse("")


@app.get("/license.json")
def license_json():
    return {
        "service": APP_NAME,
        "api_version": API_VERSION,
        "purpose": "purchase_music_license",
        "machine_readable": True,
        "currency": "TWD",
        "order_endpoint": f"{BASE_URL}/api/order",
        "tracks_endpoint": f"{BASE_URL}/api/tracks",
        "verify_endpoint": f"{BASE_URL}/api/license/verify/{{license_id}}",
        "payment_methods": ["ecpay"],
        "checkout_flow": [
            "POST /api/order",
            "Open checkout_url",
            "Pay on ECPay",
            "ECPay notifies /api/ecpay/return",
            "User returns to /order-result/{order_id}",
            "License is issued automatically",
        ],
    }


# ==============================
# 曲庫 API
# ==============================

@app.post("/api/tracks", response_model=TrackOut)
def create_track(track: TrackCreate):
    init_db()
    with db() as conn:
        exists = conn.execute("SELECT track_id FROM tracks WHERE track_id = ?", (track.track_id,)).fetchone()
        if exists:
            raise HTTPException(status_code=409, detail="track_id already exists")

        conn.execute(
            """
            INSERT INTO tracks (
                track_id, title, mood, genre, duration_seconds,
                preview_url, download_url, price_usd, price_twd,
                license_type, is_active, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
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
                track.price_twd,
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
        price_twd=track.price_twd,
        license_type=track.license_type,
        is_active=track.is_active,
    )


@app.delete("/api/tracks/{track_id}")
def delete_track(track_id: str):
    with db() as conn:
        row = conn.execute("SELECT track_id FROM tracks WHERE track_id = ?", (track_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Track not found")
        conn.execute("DELETE FROM tracks WHERE track_id = ?", (track_id,))
    return {"ok": True, "deleted": track_id}


@app.get("/api/tracks", response_model=List[TrackOut])
def list_tracks(mood: Optional[str] = None, genre: Optional[str] = None):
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
    return row_to_track(get_track_or_404(track_id))


# ==============================
# 訂單 API
# ==============================

@app.post("/api/order", response_model=OrderOut)
def create_order(payload: OrderCreate):
    init_db()
    track = get_track_or_404(payload.track_id)

    order_id = "LM-" + datetime.now().strftime("%Y%m%d") + "-" + uuid.uuid4().hex[:8].upper()
    merchant_trade_no = make_merchant_trade_no()
    amount_twd = int(track["price_twd"])
    checkout_url = f"{BASE_URL}/checkout/{order_id}"
    license_preview_url = f"{BASE_URL}/order-result/{order_id}"
    created_at = now_iso()

    with db() as conn:
        conn.execute(
            """
            INSERT INTO orders (
                order_id, merchant_trade_no, track_id, license_type, buyer_type,
                buyer_email, project_name, usage, callback_url, amount_twd,
                status, checkout_url, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                order_id,
                merchant_trade_no,
                payload.track_id,
                payload.license_type,
                payload.buyer_type,
                payload.buyer_email,
                payload.project_name,
                ",".join(payload.usage),
                payload.callback_url,
                amount_twd,
                "pending_payment",
                checkout_url,
                created_at,
            ),
        )

    return OrderOut(
        order_id=order_id,
        status="pending_payment",
        track_id=payload.track_id,
        amount_twd=amount_twd,
        checkout_url=checkout_url,
        license_preview_url=license_preview_url,
        created_at=created_at,
    )


@app.get("/api/order/{order_id}")
def get_order(order_id: str):
    with db() as conn:
        row = conn.execute("SELECT * FROM orders WHERE order_id = ?", (order_id,)).fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="Order not found")
    return dict(row)


# ==============================
# 綠界付款頁
# ==============================

@app.get("/checkout/{order_id}", response_class=HTMLResponse)
def checkout(order_id: str):
    """開啟這個網址會自動送出表單到綠界付款頁。"""
    with db() as conn:
        order = conn.execute("SELECT * FROM orders WHERE order_id = ?", (order_id,)).fetchone()
        if not order:
            raise HTTPException(status_code=404, detail="Order not found")
        track = conn.execute("SELECT * FROM tracks WHERE track_id = ?", (order["track_id"],)).fetchone()

    if not track:
        raise HTTPException(status_code=404, detail="Track not found")

    if order["status"] == "paid":
        return HTMLResponse(
            f"""
            <h2>此訂單已付款</h2>
            <p>Order ID: {order_id}</p>
            <p><a href="{BASE_URL}/order-result/{order_id}">查看授權結果</a></p>
            """
        )

    item_name = f"Music License - {track['title']}"
    trade_desc = "Commercial Music License"

    params = {
        "MerchantID": ECPAY_MERCHANT_ID,
        "MerchantTradeNo": order["merchant_trade_no"],
        "MerchantTradeDate": now_ecpay_trade_date(),
        "PaymentType": "aio",
        "TotalAmount": int(order["amount_twd"]),
        "TradeDesc": trade_desc,
        "ItemName": item_name,
        "ReturnURL": f"{BASE_URL}/api/ecpay/return",
        "OrderResultURL": f"{BASE_URL}/order-result/{order_id}",
        "ChoosePayment": "ALL",
        "EncryptType": 1,
        "ClientBackURL": f"{BASE_URL}/order-result/{order_id}",
        "CustomField1": order_id,
        "CustomField2": order["buyer_email"],
    }
    params["CheckMacValue"] = generate_check_mac_value(params)

    hidden_inputs = "\n".join(
        f'<input type="hidden" name="{k}" value="{str(v).replace(chr(34), "&quot;")}">'
        for k, v in params.items()
    )

    return HTMLResponse(
        f"""
        <!doctype html>
        <html lang="zh-Hant">
        <head>
            <meta charset="utf-8">
            <title>前往綠界付款</title>
            <meta name="viewport" content="width=device-width, initial-scale=1">
            <style>
                body {{ font-family: system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; background:#faf7ef; color:#28231f; padding:40px; }}
                .card {{ max-width:560px; margin:0 auto; background:#fff; border:1px solid #e8dfd3; border-radius:24px; padding:28px; box-shadow:0 18px 60px rgba(91,66,39,.1); }}
                button {{ background:#b88952; color:#fff; border:0; padding:12px 18px; border-radius:12px; font-weight:800; cursor:pointer; }}
            </style>
        </head>
        <body>
            <div class="card">
                <h1>正在前往綠界付款...</h1>
                <p>商品：{item_name}</p>
                <p>金額：NT${int(order['amount_twd'])}</p>
                <p>若沒有自動跳轉，請按下方按鈕。</p>
                <form id="ecpayForm" method="post" action="{ECPAY_AIO_URL}">
                    {hidden_inputs}
                    <button type="submit">前往付款</button>
                </form>
            </div>
            <script>document.getElementById('ecpayForm').submit();</script>
        </body>
        </html>
        """
    )


# ==============================
# 付款結果頁
# ==============================

@app.api_route("/order-result/{order_id}", methods=["GET", "POST"], response_class=HTMLResponse)
async def order_result(order_id: str, request: Request):
    """
    付款完成後顯示結果頁。
    - GET：給 ClientBackURL 或手動打開使用
    - POST：給綠界 OrderResultURL 前台回傳使用
    """
    posted_params = {}

    if request.method == "POST":
        form = await request.form()
        posted_params = dict(form)

        # 前台回傳也嘗試補一次付款狀態，避免 ReturnURL 比前台頁面慢到。
        if posted_params:
            rtn_code = str(posted_params.get("RtnCode", ""))
            trade_no = posted_params.get("TradeNo", "")

            if rtn_code == "1" and verify_ecpay_check_mac(posted_params):
                with db() as conn:
                    order = conn.execute(
                        "SELECT * FROM orders WHERE order_id = ?",
                        (order_id,),
                    ).fetchone()

                    if order and order["status"] != "paid":
                        conn.execute(
                            """
                            UPDATE orders
                            SET status = ?, paid_at = ?, payment_provider = ?, transaction_id = ?, raw_payment_response = ?
                            WHERE order_id = ?
                            """,
                            ("paid", now_iso(), "ecpay", trade_no, str(posted_params), order_id),
                        )

                with db() as conn:
                    paid_order = conn.execute(
                        "SELECT * FROM orders WHERE order_id = ?",
                        (order_id,),
                    ).fetchone()
                    if paid_order:
                        issue_license_for_order(paid_order, raw_payment_response=str(posted_params))

    with db() as conn:
        order = conn.execute(
            "SELECT * FROM orders WHERE order_id = ?",
            (order_id,),
        ).fetchone()

    if not order:
        return HTMLResponse(
            f"""
            <!doctype html>
            <html lang="zh-Hant">
            <head><meta charset="utf-8"><title>找不到訂單</title></head>
            <body style="font-family:system-ui;padding:40px;background:#faf7ef;">
              <div style="max-width:720px;margin:auto;background:#fff;padding:28px;border-radius:24px;">
                <h1>找不到訂單</h1>
                <p>Order ID：{order_id}</p>
                <p>如果剛剛重新部署過 Render，免費版 SQLite 可能已重置。</p>
                <p><a href="{BASE_URL}/docs">回 API 文件</a></p>
              </div>
            </body>
            </html>
            """,
            status_code=404,
        )

    lic, track = get_license_by_order_id(order_id)

    if order["status"] == "paid" and lic:
        download_url = track["download_url"] if track else "#"
        title = track["title"] if track else order["track_id"]
        license_url = f"{BASE_URL}/api/license/{lic['license_id']}"
        verify_url = f"{BASE_URL}/api/license/verify/{lic['license_id']}"

        return HTMLResponse(
            f"""
            <!doctype html>
            <html lang="zh-Hant">
            <head>
              <meta charset="utf-8">
              <meta name="viewport" content="width=device-width, initial-scale=1">
              <title>付款成功｜音樂授權已建立</title>
              <style>
                body {{font-family:system-ui,-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;background:#faf7ef;color:#28231f;padding:40px;}}
                .card {{max-width:760px;margin:auto;background:#fff;border:1px solid #e8dfd3;border-radius:26px;padding:30px;box-shadow:0 18px 60px rgba(91,66,39,.1);}}
                .ok {{display:inline-block;background:#eaf7ef;color:#2f7d57;padding:7px 12px;border-radius:999px;font-weight:800;}}
                .btn {{display:inline-flex;margin:8px 8px 0 0;padding:12px 16px;border-radius:14px;background:#b88952;color:#fff;text-decoration:none;font-weight:800;}}
                .btn.secondary {{background:#fff;color:#7a5734;border:1px solid #e8dfd3;}}
                code {{background:#f3eadc;padding:3px 6px;border-radius:7px;}}
              </style>
            </head>
            <body>
              <div class="card">
                <span class="ok">付款成功</span>
                <h1>音樂授權已建立</h1>
                <p><strong>曲目：</strong>{title}</p>
                <p><strong>Order ID：</strong><code>{order_id}</code></p>
                <p><strong>License ID：</strong><code>{lic['license_id']}</code></p>
                <p><strong>授權 Email：</strong>{lic['buyer_email']}</p>
                <p><strong>授權狀態：</strong>{lic['status']}</p>

                <a class="btn" href="{download_url}" target="_blank" rel="noopener">下載音樂檔</a>
                <a class="btn secondary" href="{license_url}" target="_blank" rel="noopener">查看授權 JSON</a>
                <a class="btn secondary" href="{verify_url}" target="_blank" rel="noopener">查驗授權</a>

                <p style="margin-top:22px;color:#756f68;font-size:14px;">
                  請保存此頁或 License ID。正式版可再加上自動寄 Email 與 PDF 授權書。
                </p>
              </div>
            </body>
            </html>
            """
        )

    return HTMLResponse(
        f"""
        <!doctype html>
        <html lang="zh-Hant">
        <head>
          <meta charset="utf-8">
          <meta name="viewport" content="width=device-width, initial-scale=1">
          <title>等待付款確認</title>
          <meta http-equiv="refresh" content="5">
          <style>
            body {{font-family:system-ui,-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;background:#faf7ef;color:#28231f;padding:40px;}}
            .card {{max-width:720px;margin:auto;background:#fff;border:1px solid #e8dfd3;border-radius:26px;padding:30px;box-shadow:0 18px 60px rgba(91,66,39,.1);}}
            code {{background:#f3eadc;padding:3px 6px;border-radius:7px;}}
          </style>
        </head>
        <body>
          <div class="card">
            <h1>等待付款確認中</h1>
            <p>Order ID：<code>{order_id}</code></p>
            <p>目前狀態：<code>{order['status']}</code></p>
            <p>頁面會每 5 秒自動重新整理。若你剛剛完成付款，請稍等幾秒。</p>
            <p><a href="{BASE_URL}/api/order/{order_id}" target="_blank">查看訂單 JSON</a></p>
          </div>
        </body>
        </html>
        """
    )


# ==============================
# 綠界背景通知
# ==============================

@app.post("/api/ecpay/return", response_class=PlainTextResponse)
async def ecpay_return(request: Request):
    """
    綠界付款結果通知端點。
    綠界要求成功接收時回傳純文字：1|OK
    """
    form = await request.form()
    params = dict(form)

    merchant_trade_no = params.get("MerchantTradeNo", "")
    rtn_code = str(params.get("RtnCode", ""))
    trade_no = params.get("TradeNo", "")
    custom_order_id = params.get("CustomField1", "")

    if not verify_ecpay_check_mac(params):
        return PlainTextResponse("0|CheckMacValue Error", status_code=400)

    with db() as conn:
        order = None
        if custom_order_id:
            order = conn.execute("SELECT * FROM orders WHERE order_id = ?", (custom_order_id,)).fetchone()
        if not order and merchant_trade_no:
            order = conn.execute("SELECT * FROM orders WHERE merchant_trade_no = ?", (merchant_trade_no,)).fetchone()
        if not order:
            return PlainTextResponse("0|Order Not Found", status_code=404)

        raw_text = str(params)

        if rtn_code == "1":
            conn.execute(
                """
                UPDATE orders
                SET status = ?, paid_at = ?, payment_provider = ?, transaction_id = ?, raw_payment_response = ?
                WHERE order_id = ?
                """,
                ("paid", now_iso(), "ecpay", trade_no, raw_text, order["order_id"]),
            )
        else:
            conn.execute(
                """
                UPDATE orders
                SET status = ?, payment_provider = ?, transaction_id = ?, raw_payment_response = ?
                WHERE order_id = ?
                """,
                ("payment_failed", "ecpay", trade_no, raw_text, order["order_id"]),
            )
            return PlainTextResponse("1|OK")

    with db() as conn:
        paid_order = conn.execute("SELECT * FROM orders WHERE order_id = ?", (order["order_id"],)).fetchone()
        if paid_order:
            issue_license_for_order(paid_order, raw_payment_response=str(params))

    return PlainTextResponse("1|OK")


# ==============================
# 手動測試付款
# ==============================

@app.post("/api/payment/manual-test")
def manual_payment_test(order_id: str = Form(...)):
    """
    測試用：不用真的跑綠界，手動把訂單改成 paid 並發 license。
    正式可刪除或加 API KEY。
    """
    with db() as conn:
        order = conn.execute("SELECT * FROM orders WHERE order_id = ?", (order_id,)).fetchone()
        if not order:
            raise HTTPException(status_code=404, detail="Order not found")

        conn.execute(
            """
            UPDATE orders
            SET status = ?, paid_at = ?, payment_provider = ?, transaction_id = ?
            WHERE order_id = ?
            """,
            ("paid", now_iso(), "manual_test", "MANUAL-TEST", order_id),
        )

    with db() as conn:
        paid_order = conn.execute("SELECT * FROM orders WHERE order_id = ?", (order_id,)).fetchone()

    license_id = issue_license_for_order(paid_order)

    return {
        "ok": True,
        "order_id": order_id,
        "license_id": license_id,
        "license_url": f"{BASE_URL}/api/license/{license_id}",
        "verify_url": f"{BASE_URL}/api/license/verify/{license_id}",
        "order_result_url": f"{BASE_URL}/order-result/{order_id}",
    }


# ==============================
# 授權查詢
# ==============================

@app.get("/api/license/{license_id}", response_model=LicenseOut)
def get_license(license_id: str):
    with db() as conn:
        lic = conn.execute("SELECT * FROM licenses WHERE license_id = ?", (license_id,)).fetchone()
        if not lic:
            raise HTTPException(status_code=404, detail="License not found")
        track = conn.execute("SELECT download_url FROM tracks WHERE track_id = ?", (lic["track_id"],)).fetchone()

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
    with db() as conn:
        lic = conn.execute("SELECT * FROM licenses WHERE license_id = ?", (license_id,)).fetchone()

    if not lic:
        return {"valid": False, "license_id": license_id, "status": "not_found"}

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
