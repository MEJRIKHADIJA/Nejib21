from __future__ import annotations

import hashlib
import hmac
import json
import secrets
import sqlite3
import uuid
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, Iterable, Iterator, List, Optional

from config import settings
from mock.enseignantes import (
    DIRECTION_ACCESS,
    ENSEIGNANTES,
    NIVEAUX,
    PRESIDENTE_ACCESS,
    get_enseignante_by_id as get_mock_enseignante_by_id,
)
from mock.enseignantes import get_all_enseignantes as get_mock_enseignantes
from mock.students import CLASS_KEYS, MOCK_STUDENTS, get_student_by_id as get_mock_student_by_id
from mock.students import get_students_by_class as get_mock_students_by_class


CLASS_KEY_BY_NIVEAU_ID = {
    "niveau_1": "PS-1",
    "niveau_2": "PS-2",
    "niveau_3": "PS-3",
    "niveau_4": "MS-1",
    "niveau_5": "MS-2",
    "niveau_6": "MS-3",
    "niveau_7": "GS-1",
    "niveau_8": "GS-FINALE",
}

CLASS_METADATA_BY_KEY = {
    "PS-1": {"cycle": "PS", "level": "1"},
    "PS-2": {"cycle": "PS", "level": "2"},
    "PS-3": {"cycle": "PS", "level": "3"},
    "MS-1": {"cycle": "MS", "level": "1"},
    "MS-2": {"cycle": "MS", "level": "2"},
    "MS-3": {"cycle": "MS", "level": "3"},
    "GS-1": {"cycle": "GS", "level": "1"},
    "GS-FINALE": {"cycle": "GS", "level": "finale"},
}

NIVEAU_BY_ID = {niveau["id"]: niveau for niveau in NIVEAUX}
_BOOTSTRAPPED = False
_PASSWORD_HASH_ITERATIONS = 200_000
_RESET_TOKEN_TTL_MINUTES = 30


def _utcnow() -> str:
    return datetime.now(timezone.utc).isoformat()


def _json_dumps(value: Any) -> str:
    return json.dumps(value, ensure_ascii=False)


def _json_loads(value: Optional[str], default: Any) -> Any:
    if not value:
        return default
    try:
        return json.loads(value)
    except json.JSONDecodeError:
        return default


def _normalize_level(value: Any) -> Any:
    if isinstance(value, str) and value.isdigit():
        return int(value)
    return value


def _public_upload_url(relative_path: Optional[str]) -> Optional[str]:
    if not relative_path:
        return None
    base_url = settings.backend_public_url.rstrip("/")
    normalized_path = relative_path.replace("\\", "/").lstrip("/")
    return f"{base_url}/{normalized_path}"


def _hash_secret(value: str, *, salt: Optional[bytes] = None) -> str:
    normalized_value = value.strip()
    salt_bytes = salt or secrets.token_bytes(16)
    digest = hashlib.pbkdf2_hmac(
        "sha256",
        normalized_value.encode("utf-8"),
        salt_bytes,
        _PASSWORD_HASH_ITERATIONS,
    )
    return (
        f"pbkdf2_sha256${_PASSWORD_HASH_ITERATIONS}$"
        f"{salt_bytes.hex()}${digest.hex()}"
    )


def _verify_secret(value: str, hashed_value: str) -> bool:
    try:
        algorithm, iterations, salt_hex, digest_hex = hashed_value.split("$", 3)
    except ValueError:
        return False

    if algorithm != "pbkdf2_sha256":
        return False

    try:
        digest = hashlib.pbkdf2_hmac(
            "sha256",
            value.strip().encode("utf-8"),
            bytes.fromhex(salt_hex),
            int(iterations),
        )
    except ValueError:
        return False

    return hmac.compare_digest(digest.hex(), digest_hex)


def _parse_datetime(value: str) -> datetime:
    parsed = datetime.fromisoformat(value)
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=timezone.utc)
    return parsed.astimezone(timezone.utc)


def _validate_password(password: str) -> str:
    cleaned_password = password.strip()
    if len(cleaned_password) < 8:
        raise ValueError("Le mot de passe doit contenir au moins 8 caractères.")
    return cleaned_password


def _student_from_row(row: sqlite3.Row) -> Dict[str, Any]:
    return {
        "id": row["id"],
        "name": row["name"],
        "cycle": row["cycle"],
        "level": _normalize_level(row["level"]),
        "class_key": row["class_key"],
        "photoPath": row["photo_path"],
        "photoUrl": _public_upload_url(row["photo_path"]),
        "fichePath": row["fiche_path"],
        "ficheUrl": _public_upload_url(row["fiche_path"]),
        "ficheFileName": row["fiche_original_name"],
    }


def _teacher_from_row(row: sqlite3.Row) -> Dict[str, Any]:
    niveau_id = row["niveau_id"]
    niveau = NIVEAU_BY_ID.get(
        niveau_id,
        {
            "id": niveau_id,
            "ordre": None,
            "nom": row["niveau_nom"],
        },
    )
    row_keys = row.keys()
    class_key = (
        row["class_key"]
        if "class_key" in row_keys
        else CLASS_KEY_BY_NIVEAU_ID.get(niveau_id)
    )
    return {
        "id": row["id"],
        "nom": row["nom"],
        "accessCode": row["access_code"],
        "niveauId": niveau_id,
        "niveau": niveau,
        "classKey": class_key,
    }


def _direction_from_row(row: sqlite3.Row) -> Dict[str, Any]:
    return {
        "id": row["id"],
        "roleVariant": row["role_variant"],
        "nom": row["nom"],
        "accessCode": row["access_code"],
    }


def _presidente_from_row(row: sqlite3.Row) -> Dict[str, Any]:
    return {
        "id": row["id"],
        "roleVariant": row["role_variant"],
        "nom": row["nom"],
        "email": row["email"],
    }


def _column_exists(conn: sqlite3.Connection, table_name: str, column_name: str) -> bool:
    rows = conn.execute(f"PRAGMA table_info({table_name})").fetchall()
    return any(row["name"] == column_name for row in rows)


def _ensure_column_exists(
    conn: sqlite3.Connection,
    table_name: str,
    column_name: str,
    definition_sql: str,
) -> None:
    if _column_exists(conn, table_name, column_name):
        return
    conn.execute(f"ALTER TABLE {table_name} ADD COLUMN {column_name} {definition_sql}")


def _evaluation_summary_from_row(row: sqlite3.Row) -> Dict[str, Any]:
    return {
        "evaluation_id": row["id"],
        "batch_id": row["batch_id"],
        "student_id": row["student_id"],
        "teacher_id": row["teacher_id"],
        "class_key": row["class_key"],
        "evaluation_mode": row["evaluation_mode"],
        "rank_in_batch": row["rank_in_batch"],
        "created_at": row["created_at"],
        "result": _json_loads(row["result_json"], {}),
        "radar": _json_loads(row["radar_json"], None),
        "specialization": _json_loads(row["specialization_json"], None),
        "promotion_eligible": bool(row["promotion_eligible"]),
        "chart_explanation": row["chart_explanation"],
        "ai_report": row["ai_report"],
    }


@contextmanager
def get_connection() -> Iterator[sqlite3.Connection]:
    db_path = settings.sqlite_path
    db_path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(db_path))
    conn.row_factory = sqlite3.Row
    # OneDrive-backed workspaces can reject SQLite's default journal writes.
    conn.execute("PRAGMA journal_mode = MEMORY")
    conn.execute("PRAGMA synchronous = OFF")
    conn.execute("PRAGMA temp_store = MEMORY")
    conn.execute("PRAGMA foreign_keys = ON")
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def bootstrap_database(force: bool = False) -> None:
    global _BOOTSTRAPPED
    if _BOOTSTRAPPED and not force:
        return
    init_database()
    sync_reference_data()
    _BOOTSTRAPPED = True


def _ensure_bootstrapped() -> None:
    if not _BOOTSTRAPPED:
        bootstrap_database()


def init_database() -> None:
    with get_connection() as conn:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS students (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                cycle TEXT NOT NULL,
                level TEXT NOT NULL,
                class_key TEXT NOT NULL,
                photo_path TEXT,
                fiche_path TEXT,
                fiche_original_name TEXT,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS enseignantes (
                id TEXT PRIMARY KEY,
                nom TEXT NOT NULL,
                access_code TEXT,
                niveau_id TEXT NOT NULL,
                niveau_nom TEXT NOT NULL,
                class_key TEXT UNIQUE,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS direction_access (
                id TEXT PRIMARY KEY,
                role_variant TEXT NOT NULL UNIQUE,
                nom TEXT NOT NULL,
                access_code TEXT,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS president_access (
                id TEXT PRIMARY KEY,
                role_variant TEXT NOT NULL UNIQUE,
                nom TEXT NOT NULL,
                email TEXT NOT NULL UNIQUE,
                password_hash TEXT NOT NULL,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL,
                password_updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS president_reset_tokens (
                id TEXT PRIMARY KEY,
                president_id TEXT NOT NULL,
                token TEXT NOT NULL UNIQUE,
                expires_at TEXT NOT NULL,
                consumed_at TEXT,
                created_at TEXT NOT NULL,
                FOREIGN KEY (president_id) REFERENCES president_access(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS evaluation_batches (
                id TEXT PRIMARY KEY,
                class_key TEXT NOT NULL,
                teacher_id TEXT,
                student_count INTEGER NOT NULL,
                class_average REAL NOT NULL,
                educator_summary TEXT,
                director_summary TEXT,
                created_at TEXT NOT NULL,
                FOREIGN KEY (teacher_id) REFERENCES enseignantes(id)
            );

            CREATE TABLE IF NOT EXISTS evaluations (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                batch_id TEXT,
                student_id TEXT NOT NULL,
                teacher_id TEXT,
                class_key TEXT NOT NULL,
                evaluation_mode TEXT NOT NULL CHECK (evaluation_mode IN ('individual', 'class')),
                rank_in_batch INTEGER,
                total_score REAL NOT NULL,
                required_score REAL NOT NULL,
                max_possible REAL NOT NULL,
                percentage REAL NOT NULL,
                avg_score REAL NOT NULL,
                required_avg_score REAL NOT NULL,
                threshold_attainment_pct REAL NOT NULL,
                threshold_gap REAL NOT NULL,
                criteria_met INTEGER NOT NULL,
                criteria_count INTEGER NOT NULL,
                promotion_eligible INTEGER NOT NULL,
                result_json TEXT NOT NULL,
                radar_json TEXT,
                chart_explanation TEXT,
                ai_report TEXT,
                specialization_json TEXT,
                created_at TEXT NOT NULL,
                FOREIGN KEY (batch_id) REFERENCES evaluation_batches(id) ON DELETE SET NULL,
                FOREIGN KEY (student_id) REFERENCES students(id),
                FOREIGN KEY (teacher_id) REFERENCES enseignantes(id)
            );

            CREATE TABLE IF NOT EXISTS evaluation_scores (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                evaluation_id INTEGER NOT NULL,
                criterion_id INTEGER NOT NULL,
                criterion_label TEXT NOT NULL,
                category TEXT NOT NULL,
                target_score INTEGER NOT NULL,
                actual_score INTEGER NOT NULL,
                specialization TEXT,
                met_expected INTEGER NOT NULL,
                FOREIGN KEY (evaluation_id) REFERENCES evaluations(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS evaluation_history (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                evaluation_id INTEGER,
                batch_id TEXT,
                event_type TEXT NOT NULL,
                payload_json TEXT NOT NULL,
                created_at TEXT NOT NULL,
                FOREIGN KEY (evaluation_id) REFERENCES evaluations(id) ON DELETE CASCADE,
                FOREIGN KEY (batch_id) REFERENCES evaluation_batches(id) ON DELETE CASCADE
            );

            CREATE INDEX IF NOT EXISTS idx_students_class_key
                ON students(class_key);
            CREATE INDEX IF NOT EXISTS idx_enseignantes_class_key
                ON enseignantes(class_key);
            CREATE INDEX IF NOT EXISTS idx_evaluations_student_id
                ON evaluations(student_id, created_at DESC);
            CREATE INDEX IF NOT EXISTS idx_evaluations_class_key
                ON evaluations(class_key, created_at DESC);
            CREATE INDEX IF NOT EXISTS idx_evaluations_batch_id
                ON evaluations(batch_id);
            CREATE INDEX IF NOT EXISTS idx_scores_evaluation_id
                ON evaluation_scores(evaluation_id);
            CREATE INDEX IF NOT EXISTS idx_history_evaluation_id
                ON evaluation_history(evaluation_id, created_at DESC);
            CREATE INDEX IF NOT EXISTS idx_history_batch_id
                ON evaluation_history(batch_id, created_at DESC);
            CREATE INDEX IF NOT EXISTS idx_batches_class_key
                ON evaluation_batches(class_key, created_at DESC);
            CREATE INDEX IF NOT EXISTS idx_president_reset_tokens_token
                ON president_reset_tokens(token);
            """
        )
        _ensure_column_exists(conn, "students", "photo_path", "TEXT")
        _ensure_column_exists(conn, "students", "fiche_path", "TEXT")
        _ensure_column_exists(conn, "students", "fiche_original_name", "TEXT")
        _ensure_column_exists(conn, "enseignantes", "access_code", "TEXT")


def sync_reference_data() -> None:
    _ensure_bootstrapped_reference_tables()
    timestamp = _utcnow()

    with get_connection() as conn:
        for class_key, students in MOCK_STUDENTS.items():
            for student in students:
                conn.execute(
                    """
                    INSERT INTO students (
                        id, name, cycle, level, class_key, photo_path, fiche_path, fiche_original_name, created_at, updated_at
                    )
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    ON CONFLICT(id) DO UPDATE SET
                        name = excluded.name,
                        cycle = excluded.cycle,
                        level = excluded.level,
                        class_key = excluded.class_key,
                        updated_at = excluded.updated_at
                    """,
                    (
                        student["id"],
                        student["name"],
                        student["cycle"],
                        str(student["level"]),
                        class_key,
                        None,
                        None,
                        None,
                        timestamp,
                        timestamp,
                    ),
                )

        for teacher in ENSEIGNANTES:
            class_key = CLASS_KEY_BY_NIVEAU_ID.get(teacher["niveauId"])
            niveau = NIVEAU_BY_ID.get(teacher["niveauId"], {})
            conn.execute(
                """
                INSERT INTO enseignantes (
                    id, nom, access_code, niveau_id, niveau_nom, class_key, created_at, updated_at
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(id) DO UPDATE SET
                    nom = excluded.nom,
                    access_code = COALESCE(enseignantes.access_code, excluded.access_code),
                    niveau_id = excluded.niveau_id,
                    niveau_nom = excluded.niveau_nom,
                    class_key = excluded.class_key,
                    updated_at = excluded.updated_at
                """,
                (
                    teacher["id"],
                    teacher["nom"],
                    teacher.get("accessCode"),
                    teacher["niveauId"],
                    niveau.get("nom", ""),
                    class_key,
                    timestamp,
                    timestamp,
                ),
            )

        for direction_entry in DIRECTION_ACCESS:
            conn.execute(
                """
                INSERT INTO direction_access (
                    id, role_variant, nom, access_code, created_at, updated_at
                )
                VALUES (?, ?, ?, ?, ?, ?)
                ON CONFLICT(id) DO UPDATE SET
                    role_variant = excluded.role_variant,
                    nom = excluded.nom,
                    access_code = COALESCE(direction_access.access_code, excluded.access_code),
                    updated_at = excluded.updated_at
                """,
                (
                    direction_entry["id"],
                    direction_entry["roleVariant"],
                    direction_entry["nom"],
                    direction_entry.get("accessCode"),
                    timestamp,
                    timestamp,
                ),
            )

        conn.execute(
            """
            INSERT INTO president_access (
                id, role_variant, nom, email, password_hash, created_at, updated_at, password_updated_at
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(id) DO UPDATE SET
                role_variant = excluded.role_variant,
                nom = excluded.nom,
                email = excluded.email,
                updated_at = excluded.updated_at
            """,
            (
                PRESIDENTE_ACCESS["id"],
                PRESIDENTE_ACCESS["roleVariant"],
                PRESIDENTE_ACCESS["nom"],
                PRESIDENTE_ACCESS["email"],
                _hash_secret(PRESIDENTE_ACCESS["password"]),
                timestamp,
                timestamp,
                timestamp,
            ),
        )


def _ensure_bootstrapped_reference_tables() -> None:
    global _BOOTSTRAPPED
    if _BOOTSTRAPPED:
        return
    init_database()


def list_class_keys() -> List[str]:
    _ensure_bootstrapped()
    with get_connection() as conn:
        rows = conn.execute("SELECT DISTINCT class_key FROM students").fetchall()

    known_keys = {row["class_key"] for row in rows}
    if not known_keys:
        return list(CLASS_KEYS)
    return [class_key for class_key in CLASS_KEYS if class_key in known_keys]


def list_students_by_class(class_key: str) -> List[Dict[str, Any]]:
    _ensure_bootstrapped()
    with get_connection() as conn:
        rows = conn.execute(
            """
            SELECT id, name, cycle, level, class_key, photo_path, fiche_path, fiche_original_name
            FROM students
            WHERE class_key = ?
            ORDER BY name COLLATE NOCASE
            """,
            (class_key,),
        ).fetchall()

    if rows:
        return [_student_from_row(row) for row in rows]
    return [
        {
            **student,
            "class_key": class_key,
            "photoPath": None,
            "photoUrl": None,
            "fichePath": None,
            "ficheUrl": None,
            "ficheFileName": None,
        }
        for student in get_mock_students_by_class(class_key)
    ]


def list_all_students() -> List[Dict[str, Any]]:
    _ensure_bootstrapped()
    with get_connection() as conn:
        rows = conn.execute(
            """
            SELECT id, name, cycle, level, class_key, photo_path, fiche_path, fiche_original_name
            FROM students
            ORDER BY name COLLATE NOCASE
            """
        ).fetchall()

    if rows:
        return [_student_from_row(row) for row in rows]

    return [
        {
            **student,
            "class_key": class_key,
            "photoPath": None,
            "photoUrl": None,
            "fichePath": None,
            "ficheUrl": None,
            "ficheFileName": None,
        }
        for class_key, students in MOCK_STUDENTS.items()
        for student in students
    ]


def get_student_by_id(student_id: str) -> Optional[Dict[str, Any]]:
    _ensure_bootstrapped()
    with get_connection() as conn:
        row = conn.execute(
            """
            SELECT id, name, cycle, level, class_key, photo_path, fiche_path, fiche_original_name
            FROM students
            WHERE id = ?
            """,
            (student_id,),
        ).fetchone()

    if row:
        return _student_from_row(row)
    student = get_mock_student_by_id(student_id)
    if not student:
        return None
    class_key = next(
        (candidate_key for candidate_key, students in MOCK_STUDENTS.items()
         if any(candidate.get("id") == student_id for candidate in students)),
        None,
    )
    return {
        **student,
        "class_key": class_key,
        "photoPath": None,
        "photoUrl": None,
        "fichePath": None,
        "ficheUrl": None,
        "ficheFileName": None,
    }


def list_enseignantes() -> List[Dict[str, Any]]:
    _ensure_bootstrapped()
    with get_connection() as conn:
        rows = conn.execute(
            """
            SELECT id, nom, access_code, niveau_id, niveau_nom, class_key
            FROM enseignantes
            ORDER BY niveau_id
            """
        ).fetchall()

    if rows:
        return [_teacher_from_row(row) for row in rows]
    return get_mock_enseignantes()


def list_niveaux() -> List[Dict[str, Any]]:
    return [
        {**niveau, "classKey": CLASS_KEY_BY_NIVEAU_ID.get(niveau["id"])}
        for niveau in sorted(NIVEAUX, key=lambda item: item.get("ordre") or 999)
    ]


def _normalize_teacher_name(name: str) -> str:
    cleaned_name = " ".join(name.strip().split())
    if len(cleaned_name) < 3:
        raise ValueError("Le nom de l'éducatrice doit contenir au moins 3 caractères.")
    return cleaned_name


def _resolve_teacher_level(niveau_id: str) -> tuple[Dict[str, Any], str]:
    niveau = NIVEAU_BY_ID.get(niveau_id)
    if not niveau:
        raise ValueError("Le niveau sélectionné est invalide.")

    class_key = CLASS_KEY_BY_NIVEAU_ID.get(niveau_id)
    if not class_key:
        raise ValueError("Aucune classe n'est liée à ce niveau.")

    return niveau, class_key


def _normalize_teacher_access_code(
    access_code: Optional[str],
    conn: sqlite3.Connection,
) -> str:
    cleaned_code = (access_code or "").strip()
    if cleaned_code:
        return cleaned_code

    rows = conn.execute(
        """
        SELECT access_code
        FROM enseignantes
        WHERE access_code IS NOT NULL
        """
    ).fetchall()

    max_suffix = 1000
    for row in rows:
        code = (row["access_code"] or "").strip().upper()
        if code.startswith("ENS") and code[3:].isdigit():
            max_suffix = max(max_suffix, int(code[3:]))

    return f"ENS{max_suffix + 1:04d}"


def _generate_teacher_id(conn: sqlite3.Connection) -> str:
    rows = conn.execute("SELECT id FROM enseignantes").fetchall()
    max_suffix = 0
    for row in rows:
        teacher_id = row["id"] or ""
        if teacher_id.startswith("ens_") and teacher_id[4:].isdigit():
            max_suffix = max(max_suffix, int(teacher_id[4:]))
    return f"ens_{max_suffix + 1}"


def get_enseignante_by_id(ens_id: str) -> Optional[Dict[str, Any]]:
    _ensure_bootstrapped()
    with get_connection() as conn:
        row = conn.execute(
            """
            SELECT id, nom, access_code, niveau_id, niveau_nom, class_key
            FROM enseignantes
            WHERE id = ?
            """,
            (ens_id,),
        ).fetchone()

    if row:
        return _teacher_from_row(row)
    return get_mock_enseignante_by_id(ens_id)


def get_enseignante_for_class(class_key: str) -> Optional[Dict[str, Any]]:
    _ensure_bootstrapped()
    with get_connection() as conn:
        row = conn.execute(
            """
            SELECT id, nom, access_code, niveau_id, niveau_nom, class_key
            FROM enseignantes
            WHERE class_key = ?
            LIMIT 1
            """,
            (class_key,),
        ).fetchone()

    if row:
        return _teacher_from_row(row)
    return None


def create_enseignante(
    nom: str,
    niveau_id: str,
    access_code: Optional[str] = None,
) -> Dict[str, Any]:
    _ensure_bootstrapped()
    cleaned_name = _normalize_teacher_name(nom)
    niveau, class_key = _resolve_teacher_level(niveau_id)
    timestamp = _utcnow()

    with get_connection() as conn:
        existing_level_row = conn.execute(
            """
            SELECT id, nom
            FROM enseignantes
            WHERE class_key = ?
            LIMIT 1
            """,
            (class_key,),
        ).fetchone()
        if existing_level_row:
            raise ValueError(
                f"Le niveau {niveau['nom']} est déjà attribué à {existing_level_row['nom']}. "
                "Utilisez Modifier pour remplacer cette éducatrice."
            )

        teacher_id = _generate_teacher_id(conn)
        resolved_access_code = _normalize_teacher_access_code(access_code, conn)

        conn.execute(
            """
            INSERT INTO enseignantes (
                id, nom, access_code, niveau_id, niveau_nom, class_key, created_at, updated_at
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                teacher_id,
                cleaned_name,
                resolved_access_code,
                niveau["id"],
                niveau["nom"],
                class_key,
                timestamp,
                timestamp,
            ),
        )

        row = conn.execute(
            """
            SELECT id, nom, access_code, niveau_id, niveau_nom, class_key
            FROM enseignantes
            WHERE id = ?
            """,
            (teacher_id,),
        ).fetchone()

    if not row:
        raise ValueError("Impossible de créer cette éducatrice.")
    return _teacher_from_row(row)


def update_enseignante(
    ens_id: str,
    nom: str,
    niveau_id: str,
    access_code: Optional[str] = None,
) -> Optional[Dict[str, Any]]:
    _ensure_bootstrapped()
    cleaned_name = _normalize_teacher_name(nom)
    niveau, class_key = _resolve_teacher_level(niveau_id)
    cleaned_code = (access_code or "").strip()
    if not cleaned_code:
        raise ValueError("Le code d'accès de l'éducatrice ne peut pas être vide.")

    timestamp = _utcnow()
    with get_connection() as conn:
        existing_teacher_row = conn.execute(
            """
            SELECT id
            FROM enseignantes
            WHERE id = ?
            LIMIT 1
            """,
            (ens_id,),
        ).fetchone()
        if not existing_teacher_row:
            return None

        existing_level_row = conn.execute(
            """
            SELECT id, nom
            FROM enseignantes
            WHERE class_key = ?
              AND id <> ?
            LIMIT 1
            """,
            (class_key, ens_id),
        ).fetchone()
        if existing_level_row:
            raise ValueError(
                f"Le niveau {niveau['nom']} est déjà attribué à {existing_level_row['nom']}."
            )

        conn.execute(
            """
            UPDATE enseignantes
            SET nom = ?,
                access_code = ?,
                niveau_id = ?,
                niveau_nom = ?,
                class_key = ?,
                updated_at = ?
            WHERE id = ?
            """,
            (
                cleaned_name,
                cleaned_code,
                niveau["id"],
                niveau["nom"],
                class_key,
                timestamp,
                ens_id,
            ),
        )

        row = conn.execute(
            """
            SELECT id, nom, access_code, niveau_id, niveau_nom, class_key
            FROM enseignantes
            WHERE id = ?
            """,
            (ens_id,),
        ).fetchone()

    return _teacher_from_row(row) if row else None


def list_direction_access() -> List[Dict[str, Any]]:
    _ensure_bootstrapped()
    with get_connection() as conn:
        rows = conn.execute(
            """
            SELECT id, role_variant, nom, access_code
            FROM direction_access
            ORDER BY nom COLLATE NOCASE
            """
        ).fetchall()

    if rows:
        return [_direction_from_row(row) for row in rows]
    return [entry.copy() for entry in DIRECTION_ACCESS]


def get_direction_access_by_id(direction_id: str) -> Optional[Dict[str, Any]]:
    _ensure_bootstrapped()
    with get_connection() as conn:
        row = conn.execute(
            """
            SELECT id, role_variant, nom, access_code
            FROM direction_access
            WHERE id = ?
            """,
            (direction_id,),
        ).fetchone()

    if row:
        return _direction_from_row(row)

    for entry in DIRECTION_ACCESS:
        if entry["id"] == direction_id:
            return entry.copy()
    return None


def update_enseignante_access_code(
    ens_id: str,
    access_code: str,
) -> Optional[Dict[str, Any]]:
    _ensure_bootstrapped()
    cleaned_code = access_code.strip()
    if not cleaned_code:
        raise ValueError("Le code d'accès ne peut pas être vide.")

    timestamp = _utcnow()
    with get_connection() as conn:
        cursor = conn.execute(
            """
            UPDATE enseignantes
            SET access_code = ?, updated_at = ?
            WHERE id = ?
            """,
            (cleaned_code, timestamp, ens_id),
        )
        if cursor.rowcount == 0:
            return None

        row = conn.execute(
            """
            SELECT id, nom, access_code, niveau_id, niveau_nom, class_key
            FROM enseignantes
            WHERE id = ?
            """,
            (ens_id,),
        ).fetchone()

    return _teacher_from_row(row) if row else None


def update_direction_access_code(
    direction_id: str,
    access_code: str,
) -> Optional[Dict[str, Any]]:
    _ensure_bootstrapped()
    cleaned_code = access_code.strip()
    if not cleaned_code:
        raise ValueError("Le code d'accès ne peut pas être vide.")

    timestamp = _utcnow()
    with get_connection() as conn:
        cursor = conn.execute(
            """
            UPDATE direction_access
            SET access_code = ?, updated_at = ?
            WHERE id = ?
            """,
            (cleaned_code, timestamp, direction_id),
        )
        if cursor.rowcount == 0:
            return None

        row = conn.execute(
            """
            SELECT id, role_variant, nom, access_code
            FROM direction_access
            WHERE id = ?
            """,
            (direction_id,),
        ).fetchone()

    return _direction_from_row(row) if row else None


def get_presidente_access() -> Dict[str, Any]:
    _ensure_bootstrapped()
    with get_connection() as conn:
        row = conn.execute(
            """
            SELECT id, role_variant, nom, email
            FROM president_access
            WHERE id = ?
            """,
            (PRESIDENTE_ACCESS["id"],),
        ).fetchone()

    if row:
        return _presidente_from_row(row)
    return {
        "id": PRESIDENTE_ACCESS["id"],
        "roleVariant": PRESIDENTE_ACCESS["roleVariant"],
        "nom": PRESIDENTE_ACCESS["nom"],
        "email": PRESIDENTE_ACCESS["email"],
    }


def authenticate_presidente(email: str, password: str) -> Optional[Dict[str, Any]]:
    _ensure_bootstrapped()
    normalized_email = email.strip().lower()
    if not normalized_email or not password.strip():
        return None

    with get_connection() as conn:
        row = conn.execute(
            """
            SELECT id, role_variant, nom, email, password_hash
            FROM president_access
            WHERE LOWER(email) = ?
            LIMIT 1
            """,
            (normalized_email,),
        ).fetchone()

    if not row:
        return None
    if not _verify_secret(password, row["password_hash"]):
        return None
    return _presidente_from_row(row)


def update_presidente_password(new_password: str) -> Dict[str, Any]:
    _ensure_bootstrapped()
    validated_password = _validate_password(new_password)
    timestamp = _utcnow()

    with get_connection() as conn:
        conn.execute(
            """
            UPDATE president_access
            SET password_hash = ?, updated_at = ?, password_updated_at = ?
            WHERE id = ?
            """,
            (
                _hash_secret(validated_password),
                timestamp,
                timestamp,
                PRESIDENTE_ACCESS["id"],
            ),
        )
        row = conn.execute(
            """
            SELECT id, role_variant, nom, email
            FROM president_access
            WHERE id = ?
            """,
            (PRESIDENTE_ACCESS["id"],),
        ).fetchone()

    if not row:
        raise ValueError("Compte présidente introuvable.")
    return _presidente_from_row(row)


def create_presidente_reset_token(email: str) -> Optional[Dict[str, Any]]:
    _ensure_bootstrapped()
    normalized_email = email.strip().lower()
    if not normalized_email:
        return None

    now = datetime.now(timezone.utc)
    expires_at = now + timedelta(minutes=_RESET_TOKEN_TTL_MINUTES)
    token = secrets.token_urlsafe(32)
    reset_id = str(uuid.uuid4())

    with get_connection() as conn:
        row = conn.execute(
            """
            SELECT id, role_variant, nom, email
            FROM president_access
            WHERE LOWER(email) = ?
            LIMIT 1
            """,
            (normalized_email,),
        ).fetchone()

        if not row:
            return None

        conn.execute(
            """
            DELETE FROM president_reset_tokens
            WHERE president_id = ?
               OR expires_at <= ?
               OR consumed_at IS NOT NULL
            """,
            (row["id"], now.isoformat()),
        )
        conn.execute(
            """
            INSERT INTO president_reset_tokens (
                id, president_id, token, expires_at, consumed_at, created_at
            )
            VALUES (?, ?, ?, ?, NULL, ?)
            """,
            (
                reset_id,
                row["id"],
                token,
                expires_at.isoformat(),
                now.isoformat(),
            ),
        )

    return {
        "email": row["email"],
        "token": token,
        "expires_at": expires_at.isoformat(),
    }


def get_presidente_reset_token_status(token: str) -> Dict[str, Any]:
    _ensure_bootstrapped()
    normalized_token = token.strip()
    if not normalized_token:
        return {"valid": False, "reason": "missing"}

    with get_connection() as conn:
        row = conn.execute(
            """
            SELECT
                t.id,
                t.expires_at,
                t.consumed_at,
                p.email
            FROM president_reset_tokens t
            JOIN president_access p ON p.id = t.president_id
            WHERE t.token = ?
            LIMIT 1
            """,
            (normalized_token,),
        ).fetchone()

    if not row:
        return {"valid": False, "reason": "not_found"}
    if row["consumed_at"]:
        return {"valid": False, "reason": "used"}
    if _parse_datetime(row["expires_at"]) <= datetime.now(timezone.utc):
        return {"valid": False, "reason": "expired"}

    return {
        "valid": True,
        "email": row["email"],
        "expires_at": row["expires_at"],
    }


def reset_presidente_password(token: str, new_password: str) -> bool:
    _ensure_bootstrapped()
    validated_password = _validate_password(new_password)
    normalized_token = token.strip()
    if not normalized_token:
        return False

    timestamp = _utcnow()

    with get_connection() as conn:
        row = conn.execute(
            """
            SELECT id, president_id, expires_at, consumed_at
            FROM president_reset_tokens
            WHERE token = ?
            LIMIT 1
            """,
            (normalized_token,),
        ).fetchone()

        if not row or row["consumed_at"]:
            return False
        if _parse_datetime(row["expires_at"]) <= datetime.now(timezone.utc):
            return False

        conn.execute(
            """
            UPDATE president_access
            SET password_hash = ?, updated_at = ?, password_updated_at = ?
            WHERE id = ?
            """,
            (
                _hash_secret(validated_password),
                timestamp,
                timestamp,
                row["president_id"],
            ),
        )
        conn.execute(
            """
            UPDATE president_reset_tokens
            SET consumed_at = ?
            WHERE id = ?
            """,
            (timestamp, row["id"]),
        )

    return True


def upsert_student(
    *,
    student_id: str,
    name: str,
    class_key: str,
) -> Dict[str, Any]:
    _ensure_bootstrapped()

    metadata = CLASS_METADATA_BY_KEY.get(class_key)
    if not metadata:
        raise ValueError(f"Unknown class_key '{class_key}'")

    timestamp = _utcnow()

    with get_connection() as conn:
        existing_row = conn.execute(
            """
            SELECT created_at
            FROM students
            WHERE id = ?
            """,
            (student_id,),
        ).fetchone()

        conn.execute(
            """
            INSERT INTO students (
                id, name, cycle, level, class_key, photo_path, fiche_path, fiche_original_name, created_at, updated_at
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(id) DO UPDATE SET
                name = excluded.name,
                cycle = excluded.cycle,
                level = excluded.level,
                class_key = excluded.class_key,
                updated_at = excluded.updated_at
            """,
            (
                student_id,
                name,
                metadata["cycle"],
                metadata["level"],
                class_key,
                None,
                None,
                None,
                existing_row["created_at"] if existing_row else timestamp,
                timestamp,
            ),
        )

    return {
        "id": student_id,
        "name": name,
        "cycle": metadata["cycle"],
        "level": _normalize_level(metadata["level"]),
        "class_key": class_key,
        "photoPath": None,
        "photoUrl": None,
        "fichePath": None,
        "ficheUrl": None,
        "ficheFileName": None,
    }


def update_student_photo(
    student_id: str,
    photo_path: str,
) -> Optional[Dict[str, Any]]:
    _ensure_bootstrapped()
    timestamp = _utcnow()

    with get_connection() as conn:
        cursor = conn.execute(
            """
            UPDATE students
            SET photo_path = ?, updated_at = ?
            WHERE id = ?
            """,
            (photo_path, timestamp, student_id),
        )
        if cursor.rowcount == 0:
            return None

        row = conn.execute(
            """
            SELECT id, name, cycle, level, class_key, photo_path, fiche_path, fiche_original_name
            FROM students
            WHERE id = ?
            """,
            (student_id,),
        ).fetchone()

    return _student_from_row(row) if row else None


def update_student_fiche(
    student_id: str,
    fiche_path: str,
    fiche_original_name: str,
) -> Optional[Dict[str, Any]]:
    _ensure_bootstrapped()
    timestamp = _utcnow()

    with get_connection() as conn:
        cursor = conn.execute(
            """
            UPDATE students
            SET fiche_path = ?, fiche_original_name = ?, updated_at = ?
            WHERE id = ?
            """,
            (fiche_path, fiche_original_name, timestamp, student_id),
        )
        if cursor.rowcount == 0:
            return None

        row = conn.execute(
            """
            SELECT id, name, cycle, level, class_key, photo_path, fiche_path, fiche_original_name
            FROM students
            WHERE id = ?
            """,
            (student_id,),
        ).fetchone()

    return _student_from_row(row) if row else None


def clear_student_fiche(
    student_id: str,
) -> Optional[Dict[str, Any]]:
    _ensure_bootstrapped()
    timestamp = _utcnow()

    with get_connection() as conn:
        cursor = conn.execute(
            """
            UPDATE students
            SET fiche_path = NULL, fiche_original_name = NULL, updated_at = ?
            WHERE id = ?
            """,
            (timestamp, student_id),
        )
        if cursor.rowcount == 0:
            return None

        row = conn.execute(
            """
            SELECT id, name, cycle, level, class_key, photo_path, fiche_path, fiche_original_name
            FROM students
            WHERE id = ?
            """,
            (student_id,),
        ).fetchone()

    return _student_from_row(row) if row else None


def _insert_evaluation(
    conn: sqlite3.Connection,
    *,
    batch_id: Optional[str],
    student_id: str,
    teacher_id: Optional[str],
    class_key: str,
    evaluation_mode: str,
    rank_in_batch: Optional[int],
    result: Dict[str, Any],
    radar: Optional[Dict[str, Any]],
    chart_explanation: Optional[str],
    ai_report: Optional[str],
    specialization: Optional[Dict[str, Any]],
    created_at: str,
) -> int:
    cursor = conn.execute(
        """
        INSERT INTO evaluations (
            batch_id,
            student_id,
            teacher_id,
            class_key,
            evaluation_mode,
            rank_in_batch,
            total_score,
            required_score,
            max_possible,
            percentage,
            avg_score,
            required_avg_score,
            threshold_attainment_pct,
            threshold_gap,
            criteria_met,
            criteria_count,
            promotion_eligible,
            result_json,
            radar_json,
            chart_explanation,
            ai_report,
            specialization_json,
            created_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            batch_id,
            student_id,
            teacher_id,
            class_key,
            evaluation_mode,
            rank_in_batch,
            result["total_score"],
            result["required_score"],
            result["max_possible"],
            result["percentage"],
            result["avg_score"],
            result["required_avg_score"],
            result["threshold_attainment_pct"],
            result["threshold_gap"],
            result["criteria_met"],
            result["criteria_count"],
            int(bool(result["promotion_eligible"])),
            _json_dumps(result),
            _json_dumps(radar) if radar else None,
            chart_explanation,
            ai_report,
            _json_dumps(specialization) if specialization else None,
            created_at,
        ),
    )
    return int(cursor.lastrowid)


def _insert_score_rows(
    conn: sqlite3.Connection,
    evaluation_id: int,
    criteria: Iterable[Dict[str, Any]],
    scores: Dict[int, int],
) -> None:
    rows = []
    for criterion in criteria:
        criterion_id = int(criterion["id"])
        actual_score = int(scores.get(criterion_id, 0) or 0)
        target_score = int(
            criterion.get("target_score", criterion.get("weight", 0)) or 0
        )
        rows.append(
            (
                evaluation_id,
                criterion_id,
                criterion["criterion"],
                criterion["category"],
                target_score,
                actual_score,
                criterion.get("specialization"),
                int(actual_score >= target_score),
            )
        )

    conn.executemany(
        """
        INSERT INTO evaluation_scores (
            evaluation_id,
            criterion_id,
            criterion_label,
            category,
            target_score,
            actual_score,
            specialization,
            met_expected
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        """,
        rows,
    )


def _insert_history_event(
    conn: sqlite3.Connection,
    *,
    event_type: str,
    payload: Dict[str, Any],
    created_at: str,
    evaluation_id: Optional[int] = None,
    batch_id: Optional[str] = None,
) -> None:
    conn.execute(
        """
        INSERT INTO evaluation_history (
            evaluation_id,
            batch_id,
            event_type,
            payload_json,
            created_at
        )
        VALUES (?, ?, ?, ?, ?)
        """,
        (
            evaluation_id,
            batch_id,
            event_type,
            _json_dumps(payload),
            created_at,
        ),
    )


def save_individual_evaluation(
    *,
    student: Dict[str, Any],
    class_key: str,
    criteria: List[Dict[str, Any]],
    scores: Dict[int, int],
    result: Dict[str, Any],
    radar: Dict[str, Any],
    chart_explanation: str,
    ai_report: str,
    specialization: Optional[Dict[str, Any]],
    teacher_id: Optional[str] = None,
) -> int:
    _ensure_bootstrapped()
    created_at = _utcnow()
    resolved_teacher = teacher_id or (get_enseignante_for_class(class_key) or {}).get("id")

    with get_connection() as conn:
        evaluation_id = _insert_evaluation(
            conn,
            batch_id=None,
            student_id=student["id"],
            teacher_id=resolved_teacher,
            class_key=class_key,
            evaluation_mode="individual",
            rank_in_batch=None,
            result=result,
            radar=radar,
            chart_explanation=chart_explanation,
            ai_report=ai_report,
            specialization=specialization,
            created_at=created_at,
        )
        _insert_score_rows(conn, evaluation_id, criteria, scores)
        _insert_history_event(
            conn,
            evaluation_id=evaluation_id,
            event_type="evaluation_created",
            payload={
                "student": student,
                "class_key": class_key,
                "teacher_id": resolved_teacher,
                "evaluation_mode": "individual",
                "result": result,
                "radar": radar,
                "specialization": specialization,
            },
            created_at=created_at,
        )

    return evaluation_id


def save_class_evaluation_batch(
    *,
    class_key: str,
    criteria: List[Dict[str, Any]],
    ranked_students: List[Dict[str, Any]],
    educator_summary: str,
    director_summary: str,
    teacher_id: Optional[str] = None,
) -> str:
    _ensure_bootstrapped()
    created_at = _utcnow()
    batch_id = str(uuid.uuid4())
    resolved_teacher = teacher_id or (get_enseignante_for_class(class_key) or {}).get("id")
    class_average = (
        sum(entry["result"]["percentage"] for entry in ranked_students) / len(ranked_students)
        if ranked_students else 0
    )

    with get_connection() as conn:
        conn.execute(
            """
            INSERT INTO evaluation_batches (
                id,
                class_key,
                teacher_id,
                student_count,
                class_average,
                educator_summary,
                director_summary,
                created_at
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                batch_id,
                class_key,
                resolved_teacher,
                len(ranked_students),
                class_average,
                educator_summary,
                director_summary,
                created_at,
            ),
        )

        _insert_history_event(
            conn,
            batch_id=batch_id,
            event_type="class_batch_created",
            payload={
                "class_key": class_key,
                "teacher_id": resolved_teacher,
                "student_count": len(ranked_students),
                "class_average": round(class_average, 2),
            },
            created_at=created_at,
        )

        for entry in ranked_students:
            evaluation_id = _insert_evaluation(
                conn,
                batch_id=batch_id,
                student_id=entry["student"]["id"],
                teacher_id=resolved_teacher,
                class_key=class_key,
                evaluation_mode="class",
                rank_in_batch=entry.get("rank"),
                result=entry["result"],
                radar=entry.get("radar"),
                chart_explanation=None,
                ai_report=None,
                specialization=None,
                created_at=created_at,
            )
            _insert_score_rows(conn, evaluation_id, criteria, entry.get("scores", {}))
            _insert_history_event(
                conn,
                evaluation_id=evaluation_id,
                batch_id=batch_id,
                event_type="evaluation_created",
                payload={
                    "student": entry["student"],
                    "class_key": class_key,
                    "teacher_id": resolved_teacher,
                    "evaluation_mode": "class",
                    "rank_in_batch": entry.get("rank"),
                    "result": entry["result"],
                },
                created_at=created_at,
            )

    return batch_id


def _get_score_rows(
    conn: sqlite3.Connection,
    evaluation_id: int,
) -> List[Dict[str, Any]]:
    rows = conn.execute(
        """
        SELECT
            criterion_id,
            criterion_label,
            category,
            target_score,
            actual_score,
            specialization,
            met_expected
        FROM evaluation_scores
        WHERE evaluation_id = ?
        ORDER BY criterion_id
        """,
        (evaluation_id,),
    ).fetchall()

    return [
        {
            "criterion_id": row["criterion_id"],
            "criterion": row["criterion_label"],
            "category": row["category"],
            "target_score": row["target_score"],
            "actual_score": row["actual_score"],
            "specialization": row["specialization"],
            "met_expected": bool(row["met_expected"]),
        }
        for row in rows
    ]


def _get_history_rows(
    conn: sqlite3.Connection,
    *,
    evaluation_id: Optional[int] = None,
    batch_id: Optional[str] = None,
) -> List[Dict[str, Any]]:
    if evaluation_id is not None:
        rows = conn.execute(
            """
            SELECT event_type, payload_json, created_at
            FROM evaluation_history
            WHERE evaluation_id = ?
            ORDER BY created_at DESC
            """,
            (evaluation_id,),
        ).fetchall()
    elif batch_id is not None:
        rows = conn.execute(
            """
            SELECT event_type, payload_json, created_at
            FROM evaluation_history
            WHERE batch_id = ?
            ORDER BY created_at DESC
            """,
            (batch_id,),
        ).fetchall()
    else:
        return []

    return [
        {
            "event_type": row["event_type"],
            "payload": _json_loads(row["payload_json"], {}),
            "created_at": row["created_at"],
        }
        for row in rows
    ]


def get_evaluation_detail(evaluation_id: int) -> Optional[Dict[str, Any]]:
    _ensure_bootstrapped()
    with get_connection() as conn:
        row = conn.execute(
            """
            SELECT *
            FROM evaluations
            WHERE id = ?
            """,
            (evaluation_id,),
        ).fetchone()

        if not row:
            return None

        evaluation = _evaluation_summary_from_row(row)
        student = conn.execute(
            """
            SELECT id, name, cycle, level, class_key, photo_path, fiche_path, fiche_original_name
            FROM students
            WHERE id = ?
            """,
            (row["student_id"],),
        ).fetchone()
        teacher = None
        if row["teacher_id"]:
            teacher = conn.execute(
                """
                SELECT id, nom, access_code, niveau_id, niveau_nom, class_key
                FROM enseignantes
                WHERE id = ?
                """,
                (row["teacher_id"],),
            ).fetchone()

        evaluation["student"] = _student_from_row(student) if student else get_mock_student_by_id(row["student_id"])
        evaluation["teacher"] = _teacher_from_row(teacher) if teacher else None
        evaluation["scores"] = _get_score_rows(conn, evaluation_id)
        evaluation["history"] = _get_history_rows(conn, evaluation_id=evaluation_id)
        return evaluation


def list_student_evaluation_history(
    student_id: str,
    *,
    limit: int = 10,
) -> List[Dict[str, Any]]:
    _ensure_bootstrapped()
    with get_connection() as conn:
        rows = conn.execute(
            """
            SELECT *
            FROM evaluations
            WHERE student_id = ?
            ORDER BY created_at DESC
            LIMIT ?
            """,
            (student_id, limit),
        ).fetchall()

        history = []
        for row in rows:
            item = _evaluation_summary_from_row(row)
            teacher = None
            if row["teacher_id"]:
                teacher = conn.execute(
                    """
                    SELECT id, nom, access_code, niveau_id, niveau_nom, class_key
                    FROM enseignantes
                    WHERE id = ?
                    """,
                    (row["teacher_id"],),
                ).fetchone()
            item["teacher"] = _teacher_from_row(teacher) if teacher else None
            item["scores"] = _get_score_rows(conn, row["id"])
            item["history"] = _get_history_rows(conn, evaluation_id=row["id"])
            history.append(item)

    return history


def list_class_evaluation_batches(
    class_key: str,
    *,
    limit: int = 10,
) -> List[Dict[str, Any]]:
    _ensure_bootstrapped()
    with get_connection() as conn:
        batch_rows = conn.execute(
            """
            SELECT *
            FROM evaluation_batches
            WHERE class_key = ?
            ORDER BY created_at DESC
            LIMIT ?
            """,
            (class_key, limit),
        ).fetchall()

        history = []
        for batch_row in batch_rows:
            teacher = None
            if batch_row["teacher_id"]:
                teacher = conn.execute(
                    """
                    SELECT id, nom, access_code, niveau_id, niveau_nom, class_key
                    FROM enseignantes
                    WHERE id = ?
                    """,
                    (batch_row["teacher_id"],),
                ).fetchone()

            evaluation_rows = conn.execute(
                """
                SELECT *
                FROM evaluations
                WHERE batch_id = ?
                ORDER BY rank_in_batch ASC, created_at ASC
                """,
                (batch_row["id"],),
            ).fetchall()

            evaluations = []
            for evaluation_row in evaluation_rows:
                item = _evaluation_summary_from_row(evaluation_row)
                student = conn.execute(
                    """
                    SELECT id, name, cycle, level, class_key, photo_path, fiche_path, fiche_original_name
                    FROM students
                    WHERE id = ?
                    """,
                    (evaluation_row["student_id"],),
                ).fetchone()
                item["student"] = (
                    _student_from_row(student)
                    if student
                    else get_mock_student_by_id(evaluation_row["student_id"])
                )
                evaluations.append(item)

            history.append(
                {
                    "batch_id": batch_row["id"],
                    "class_key": batch_row["class_key"],
                    "student_count": batch_row["student_count"],
                    "class_average": round(batch_row["class_average"], 1),
                    "educator_summary": batch_row["educator_summary"],
                    "director_summary": batch_row["director_summary"],
                    "created_at": batch_row["created_at"],
                    "teacher": _teacher_from_row(teacher) if teacher else None,
                    "history": _get_history_rows(conn, batch_id=batch_row["id"]),
                    "evaluations": evaluations,
                }
            )

    return history
