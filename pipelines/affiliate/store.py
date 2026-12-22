"""SQLite store isolated in workspace/affiliate/affiliate.db."""

from __future__ import annotations

import json
import sqlite3
import threading
from pathlib import Path

from .paths import DB_PATH

SCHEMA = """
CREATE TABLE IF NOT EXISTS products (
    product_id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    confirmed_price_today TEXT DEFAULT '',
    threads_source TEXT DEFAULT '',
    shop_source TEXT DEFAULT '',
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS affiliate_videos (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    product_id TEXT NOT NULL,
    title TEXT NOT NULL,
    path TEXT NOT NULL,
    duration REAL DEFAULT 0,
    spec_json TEXT DEFAULT '{}',
    created_at TEXT DEFAULT (datetime('now'))
);
"""


class AffiliateStore:
    def __init__(self, db_path: Path = DB_PATH) -> None:
        self._path = db_path
        self._path.parent.mkdir(parents=True, exist_ok=True)
        self._local = threading.local()
        self.db.executescript(SCHEMA)

    @property
    def db(self) -> sqlite3.Connection:
        if not getattr(self._local, "conn", None):
            conn = sqlite3.connect(self._path, timeout=30)
            conn.row_factory = sqlite3.Row
            self._local.conn = conn
        return self._local.conn

    def close(self) -> None:
        conn = getattr(self._local, "conn", None)
        if conn is not None:
            conn.close()
            self._local.conn = None

    def upsert_product(
        self,
        product_id: str,
        name: str,
        *,
        confirmed_price_today: str = "",
        threads_source: str = "",
        shop_source: str = "",
    ) -> dict:
        self.db.execute(
            """INSERT INTO products (product_id, name, confirmed_price_today, threads_source, shop_source)
               VALUES (?, ?, ?, ?, ?)
               ON CONFLICT(product_id) DO UPDATE SET
                 name = excluded.name,
                 confirmed_price_today = COALESCE(NULLIF(excluded.confirmed_price_today, ''), products.confirmed_price_today),
                 threads_source = COALESCE(NULLIF(excluded.threads_source, ''), products.threads_source),
                 shop_source = COALESCE(NULLIF(excluded.shop_source, ''), products.shop_source),
                 updated_at = datetime('now')""",
            (product_id, name, confirmed_price_today, threads_source, shop_source),
        )
        self.db.commit()
        return self.get_product(product_id)  # type: ignore[return-value]

    def set_price(self, product_id: str, price_today: str) -> None:
        self.db.execute(
            "UPDATE products SET confirmed_price_today = ?, updated_at = datetime('now') WHERE product_id = ?",
            (price_today.strip(), product_id),
        )
        self.db.commit()

    def get_product(self, product_id: str) -> dict | None:
        r = self.db.execute("SELECT * FROM products WHERE product_id = ?", (product_id,)).fetchone()
        return dict(r) if r else None

    def find_by_shop_source(self, shop_url: str = "", product_name: str = "") -> dict | None:
        clean_url = (shop_url or "").split("?")[0].split("#")[0].strip().lower()
        if clean_url:
            for row in self.list_products():
                row_url = str(row.get("shop_source") or "").split("?")[0].split("#")[0].strip().lower()
                if row_url and row_url == clean_url:
                    return row
        clean_name = (product_name or "").strip().lower()
        if len(clean_name) >= 6:
            for row in self.list_products():
                if str(row.get("name") or "").strip().lower() == clean_name:
                    return row
        return None

    def list_products(self) -> list[dict]:
        return [dict(r) for r in self.db.execute("SELECT * FROM products ORDER BY updated_at DESC")]

    def delete_product(self, product_id: str) -> None:
        self.db.execute("DELETE FROM affiliate_videos WHERE product_id = ?", (product_id,))
        self.db.execute("DELETE FROM products WHERE product_id = ?", (product_id,))
        self.db.commit()

    def add_video(self, product_id: str, title: str, path: Path, duration: float, spec: dict) -> int:
        cur = self.db.execute(
            "INSERT INTO affiliate_videos (product_id, title, path, duration, spec_json) VALUES (?, ?, ?, ?, ?)",
            (product_id, title, str(path), duration, json.dumps(spec, ensure_ascii=False)),
        )
        self.db.commit()
        return cur.lastrowid

    def list_videos(self, product_id: str | None = None) -> list[dict]:
        if product_id:
            rows = self.db.execute(
                "SELECT * FROM affiliate_videos WHERE product_id = ? ORDER BY id DESC", (product_id,)
            )
        else:
            rows = self.db.execute("SELECT * FROM affiliate_videos ORDER BY id DESC")
        return [dict(r) for r in rows]
