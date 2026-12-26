"""NEXORA Backup, Verify & Cross-Database Migration CLI (Part 19).

Supports exporting ALL 15 NEXORA tables (SQLite or PostgreSQL) to a portable,
SHA-256 checksummed JSON snapshot while keeping biometric embeddings encrypted
at rest (`embedding_ciphertext` encoded as base64 ciphertext, never decrypted).

Usage (from repository root):
    # 1. Create backup snapshot + SQLite file backup (if SQLite source)
    NEXORA\\backend\\.venv\\Scripts\\python.exe NEXORA\\backend\\scripts\\backup_and_migrate.py backup

    # 2. Verify snapshot integrity
    NEXORA\\backend\\.venv\\Scripts\\python.exe NEXORA\\backend\\scripts\\backup_and_migrate.py verify --file NEXORA\\backups\\<snapshot>.json

    # 3. Restore / migrate snapshot to target database (dry-run first!)
    NEXORA\\backend\\.venv\\Scripts\\python.exe NEXORA\\backend\\scripts\\backup_and_migrate.py restore --file NEXORA\\backups\\<snapshot>.json --target-url sqlite:///path/to/target.db --dry-run
    NEXORA\\backend\\.venv\\Scripts\\python.exe NEXORA\\backend\\scripts\\backup_and_migrate.py restore --file NEXORA\\backups\\<snapshot>.json --target-url postgresql+psycopg://USER:PASS@HOST:5432/DB --confirm-restore
"""

from __future__ import annotations

import argparse
import base64
import hashlib
import json
import sqlite3
import sys
from datetime import date, datetime, timezone
from pathlib import Path
from typing import Any

BACKEND_DIR = Path(__file__).resolve().parents[1]
NEXORA_ROOT = BACKEND_DIR.parent
DEFAULT_BACKUP_DIR = NEXORA_ROOT / "backups"

if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from sqlalchemy import create_engine, insert, select, text
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.db.session import Base
import app.models  # noqa: F401 - register all ORM tables

# Foreign-key safe insertion order (reverse for clearing/checks)
ORDERED_TABLE_NAMES: tuple[str, ...] = (
    "departments",
    "users",
    "zis",
    "gis",
    "traffic_points",
    "point_allocations",
    "employees",
    "employee_face_embeddings",
    "attendance",
    "attendance_audit_logs",
    "staff_transfers",
    "emergency_alerts",
    "reports",
    "notifications",
    "activity_logs",
)


def _serialize_value(val: Any) -> Any:
    if val is None or isinstance(val, (bool, int, float, str)):
        return val
    if isinstance(val, bytes):
        return {"__type__": "bytes_b64", "value": base64.b64encode(val).decode("ascii")}
    if isinstance(val, datetime):
        return {"__type__": "datetime", "value": val.isoformat()}
    if isinstance(val, date):
        return {"__type__": "date", "value": val.isoformat()}
    if isinstance(val, (list, dict)):
        return val
    return str(val)


def _deserialize_value(val: Any) -> Any:
    if isinstance(val, dict) and "__type__" in val:
        kind = val["__type__"]
        raw = val["value"]
        if kind == "bytes_b64":
            return base64.b64decode(raw.encode("ascii"))
        if kind == "datetime":
            return datetime.fromisoformat(raw)
        if kind == "date":
            return date.fromisoformat(raw)
    return val


def _canonical_sha256(tables_payload: dict[str, list[dict[str, Any]]]) -> str:
    canonical = json.dumps(tables_payload, sort_keys=True, separators=(",", ":")).encode("utf-8")
    return hashlib.sha256(canonical).hexdigest()


def cmd_backup(source_url: str, output_dir: Path) -> Path:
    output_dir.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S")

    engine = create_engine(source_url, future=True)
    tables_payload: dict[str, list[dict[str, Any]]] = {}
    counts: dict[str, int] = {}

    try:
        with Session(engine) as db:
            for name in ORDERED_TABLE_NAMES:
                table = Base.metadata.tables[name]
                rows = db.execute(select(table)).mappings().all()
                serialized_rows = [
                    {col: _serialize_value(row[col]) for col in row.keys()}
                    for row in rows
                ]
                tables_payload[name] = serialized_rows
                counts[name] = len(serialized_rows)
    finally:
        engine.dispose()

    snapshot = {
        "format": "nexora-backup-v1",
        "created_at": datetime.now(timezone.utc).isoformat(),
        "source_dialect": source_url.split(":", 1)[0].split("+", 1)[0],
        "table_counts": counts,
        "sha256": _canonical_sha256(tables_payload),
        "tables": tables_payload,
    }

    json_path = output_dir / f"nexora_snapshot_{stamp}.json"
    json_path.write_text(json.dumps(snapshot, indent=2), encoding="utf-8")
    print(f"Snapshot written: {json_path}")
    print(f"SHA-256: {snapshot['sha256']}")
    print(f"Counts: {counts}")

    # Also write a native SQLite online backup if source is SQLite
    if source_url.startswith("sqlite:///"):
        sqlite_file = Path(source_url.removeprefix("sqlite:///"))
        if sqlite_file.exists():
            db_backup = output_dir / f"nexora_db_{stamp}.db"
            src = sqlite3.connect(f"file:{sqlite_file}?mode=ro", uri=True)
            dst = sqlite3.connect(db_backup)
            try:
                src.backup(dst)
            finally:
                dst.close()
                src.close()
            print(f"SQLite binary backup written: {db_backup}")

    return json_path


def cmd_verify(snapshot_path: Path) -> bool:
    if not snapshot_path.exists():
        print(f"ERROR: File not found: {snapshot_path}", file=sys.stderr)
        return False
    data = json.loads(snapshot_path.read_text(encoding="utf-8"))
    if data.get("format") != "nexora-backup-v1":
        print("ERROR: Unsupported backup format.", file=sys.stderr)
        return False

    tables = data.get("tables", {})
    computed = _canonical_sha256(tables)
    if computed != data.get("sha256"):
        print("ERROR: SHA-256 integrity check FAILED!", file=sys.stderr)
        return False

    for name in ORDERED_TABLE_NAMES:
        expected = data.get("table_counts", {}).get(name, 0)
        actual = len(tables.get(name, []))
        if expected != actual:
            print(f"ERROR: Row count mismatch for {name}: expected {expected}, got {actual}", file=sys.stderr)
            return False

    print(f"VERIFIED OK: {snapshot_path.name} ({sum(data['table_counts'].values())} total rows, SHA-256 match)")
    return True


def cmd_restore(snapshot_path: Path, target_url: str, dry_run: bool, confirm_restore: bool) -> int:
    if not cmd_verify(snapshot_path):
        return 1

    data = json.loads(snapshot_path.read_text(encoding="utf-8"))
    tables = data["tables"]

    if dry_run:
        print(f"DRY RUN OK: would restore {len(ORDERED_TABLE_NAMES)} tables into target dialect '{target_url.split(':', 1)[0]}'.")
        return 0

    if not confirm_restore:
        print(
            "ABORTED: Pass --confirm-restore to execute restore (or --dry-run to preview). Existing data will NOT be discarded silently.",
            file=sys.stderr,
        )
        return 2

    engine = create_engine(target_url, future=True)
    try:
        Base.metadata.create_all(engine)
        with engine.begin() as conn:
            # Guard against silently overwriting populated target DB
            existing_total = 0
            for name in ORDERED_TABLE_NAMES:
                existing_total += int(conn.execute(text(f'SELECT COUNT(*) FROM "{name}"')).scalar() or 0)
            if existing_total > 0:
                print(
                    f"ABORTED: Target database is NOT empty ({existing_total} existing rows). Use a clean target database to avoid overwriting live data.",
                    file=sys.stderr,
                )
                return 3

            for name in ORDERED_TABLE_NAMES:
                raw_rows = tables.get(name, [])
                if not raw_rows:
                    continue
                table = Base.metadata.tables[name]
                decoded_rows = [
                    {k: _deserialize_value(v) for k, v in row.items()}
                    for row in raw_rows
                ]
                conn.execute(insert(table), decoded_rows)

            # On PostgreSQL, advance serial sequences to MAX(id)
            if engine.dialect.name == "postgresql":
                for name in ORDERED_TABLE_NAMES:
                    if "id" in Base.metadata.tables[name].c:
                        conn.execute(
                            text(
                                f"SELECT setval(pg_get_serial_sequence('{name}', 'id'), "
                                f"COALESCE((SELECT MAX(id) FROM \"{name}\"), 1), true);"
                            )
                        )

        print(f"RESTORE COMPLETE: {sum(data['table_counts'].values())} rows restored across {len(ORDERED_TABLE_NAMES)} tables.")
        return 0
    finally:
        engine.dispose()


def main() -> int:
    parser = argparse.ArgumentParser(description="NEXORA Backup & Migration Utility")
    sub = parser.add_subparsers(dest="command", required=True)

    p_bak = sub.add_parser("backup", help="Export full encrypted-safe snapshot")
    p_bak.add_argument("--source-url", default="", help="Override source SQLAlchemy DATABASE_URL")
    p_bak.add_argument("--output-dir", default=str(DEFAULT_BACKUP_DIR), help="Directory to store backup files")

    p_ver = sub.add_parser("verify", help="Verify snapshot SHA-256 and counts")
    p_ver.add_argument("--file", required=True, help="Path to snapshot JSON file")

    p_res = sub.add_parser("restore", help="Restore/migrate snapshot into a clean target database")
    p_res.add_argument("--file", required=True, help="Path to snapshot JSON file")
    p_res.add_argument("--target-url", required=True, help="Target SQLAlchemy DATABASE_URL")
    p_res.add_argument("--dry-run", action="store_true", help="Validate without writing")
    p_res.add_argument("--confirm-restore", action="store_true", help="Explicitly confirm restore")

    args = parser.parse_args()
    if args.command == "backup":
        src_url = args.source_url or get_settings().resolved_database_url
        cmd_backup(src_url, Path(args.output_dir))
        return 0
    if args.command == "verify":
        return 0 if cmd_verify(Path(args.file)) else 1
    if args.command == "restore":
        return cmd_restore(Path(args.file), args.target_url, args.dry_run, args.confirm_restore)
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
