
# ==============================================================================
# CAVA+ — TiDB CLOUD DATABASE MODULE
# Central database connection, patient visits, audit history and recommendations
# ==============================================================================

import os
import json
import time
import queue
import logging
import pymysql

from dotenv import load_dotenv
from datetime import datetime, timezone, timedelta
from typing import List, Dict, Optional, Any
from pymysql.cursors import DictCursor


# ==============================================================================
# ENVIRONMENT CONFIGURATION
# ==============================================================================

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
load_dotenv(os.path.join(BASE_DIR, ".env"))

IST_OFFSET = timezone(timedelta(hours=5, minutes=30))

logger = logging.getLogger("cava.database")
if not logger.handlers:
    logging.basicConfig(level=logging.INFO)


# ==============================================================================
# DATABASE CONNECTION & RETRY CONFIGURATION
# ==============================================================================

TRANSIENT_MYSQL_ERROR_CODES = {
    2003,  # Can't connect to MySQL server
    2006,  # MySQL server has gone away
    2013,  # Lost connection to MySQL server during query (incl. handshake timeout)
    2055,  # Lost connection to MySQL server (system error)
}


class DatabaseConnectionError(RuntimeError):
    """Raised when TiDB Cloud cannot be reached or times out after retries."""


def _resolve_ssl_ca_path() -> str:
    """Resolves and validates the TiDB Cloud SSL CA certificate path."""
    raw_ca = (os.getenv("DB_SSL_CA") or "").strip()

    if not raw_ca:
        default_ca = os.path.join(BASE_DIR, "isrgrootx1.pem")
        if os.path.isfile(default_ca):
            return default_ca
        raise RuntimeError(
            "TiDB SSL certificate path is not configured. Set DB_SSL_CA in your environment."
        )

    if os.path.isfile(raw_ca):
        return raw_ca

    if not os.path.isabs(raw_ca):
        rel_candidate = os.path.join(BASE_DIR, raw_ca)
        if os.path.isfile(rel_candidate):
            return rel_candidate

    raise RuntimeError(
        "TiDB SSL certificate file not found at the configured DB_SSL_CA path."
    )


def _is_transient_db_error(exc: Exception) -> bool:
    """Returns True for transient network/handshake timeouts safe to retry."""
    if isinstance(exc, (TimeoutError, ConnectionError, OSError)):
        return True
    if isinstance(exc, pymysql.err.InterfaceError):
        return True
    if isinstance(exc, pymysql.err.OperationalError):
        code = exc.args[0] if exc.args else None
        msg = str(exc).lower()
        if code in TRANSIENT_MYSQL_ERROR_CODES:
            return True
        if any(hint in msg for hint in ("timed out", "lost connection", "gone away", "reset by peer")):
            return True
    return False


_CONNECTION_POOL: "queue.LifoQueue" = queue.LifoQueue(maxsize=6)


class _PooledConnection:
    """Wraps a PyMySQL connection so close() returns healthy sockets to the pool."""

    def __init__(self, raw_conn):
        self._conn = raw_conn
        self._returned = False

    @property
    def open(self) -> bool:
        return not self._returned and bool(getattr(self._conn, "open", False))

    def cursor(self, *args, **kwargs):
        return self._conn.cursor(*args, **kwargs)

    def commit(self):
        return self._conn.commit()

    def rollback(self):
        return self._conn.rollback()

    def _force_close(self):
        self._returned = True
        try:
            self._conn._force_close()
        except Exception:
            pass

    def close(self):
        if self._returned:
            return
        self._returned = True
        if not getattr(self._conn, "open", False):
            self._force_close()
            return
        try:
            # Roll back any uncommitted read snapshot so next checkout reads fresh commits.
            self._conn.rollback()
            _CONNECTION_POOL.put_nowait(self._conn)
        except queue.Full:
            try:
                self._conn.close()
            except Exception:
                self._force_close()
        except Exception:
            self._force_close()

    def __getattr__(self, name):
        return getattr(self._conn, name)


def close_connection_safely(conn) -> None:
    """Closes or returns a PyMySQL connection safely without raising secondary socket errors."""
    if conn is None:
        return
    try:
        conn.close()
    except Exception:
        try:
            conn._force_close()
        except Exception:
            pass


def _checkout_pooled_connection():
    """Returns a healthy pooled connection or None if pool is empty/stale."""
    while True:
        try:
            raw_conn = _CONNECTION_POOL.get_nowait()
        except queue.Empty:
            return None

        try:
            if getattr(raw_conn, "open", False):
                raw_conn.ping(reconnect=False)
                raw_conn.rollback()
                return _PooledConnection(raw_conn)
        except Exception:
            pass

        try:
            raw_conn._force_close()
        except Exception:
            pass


def get_db_connection(max_retries: int = 2, use_pool: bool = True):
    """Creates or reuses a secure, SSL-verified TiDB Cloud connection with retry on transient timeouts."""

    if use_pool:
        pooled = _checkout_pooled_connection()
        if pooled is not None:
            return pooled

    required_vars = [
        "DB_HOST", "DB_USER", "DB_PASSWORD", "DB_NAME", "DB_PORT"
    ]

    missing = [key for key in required_vars if not os.getenv(key)]

    if missing:
        raise RuntimeError(
            f"Missing database environment variables: {', '.join(missing)}"
        )

    ssl_ca = _resolve_ssl_ca_path()

    db_host = os.getenv("DB_HOST", "").strip()
    db_name = os.getenv("DB_NAME", "").strip()
    db_port = int(os.getenv("DB_PORT", "4000"))
    connect_timeout = max(5, int(os.getenv("DB_CONNECT_TIMEOUT", "20")))
    read_timeout = max(10, int(os.getenv("DB_READ_TIMEOUT", "45")))
    write_timeout = max(10, int(os.getenv("DB_WRITE_TIMEOUT", "30")))

    attempts = max(1, int(max_retries) + 1)
    backoff_seconds = (0.6, 1.5, 3.0)
    last_error: Optional[Exception] = None

    for attempt in range(1, attempts + 1):
        try:
            # Pass ssl_ca directly (not inside ssl={}) so PyMySQL preserves both
            # the custom CA file and strict hostname/certificate verification.
            raw_conn = pymysql.connect(
                host=db_host,
                user=os.getenv("DB_USER"),
                password=os.getenv("DB_PASSWORD"),
                database=db_name,
                port=db_port,
                cursorclass=DictCursor,
                autocommit=False,
                connect_timeout=connect_timeout,
                read_timeout=read_timeout,
                write_timeout=write_timeout,
                charset="utf8mb4",
                ssl_ca=ssl_ca,
                ssl_verify_cert=True,
                ssl_verify_identity=True
            )
            return _PooledConnection(raw_conn) if use_pool else raw_conn
        except Exception as exc:
            last_error = exc
            err_code = exc.args[0] if getattr(exc, "args", None) else type(exc).__name__
            is_transient = _is_transient_db_error(exc)

            logger.warning(
                "[Database] Connection attempt %d/%d to %s:%d/%s failed (%s: %s)",
                attempt,
                attempts,
                db_host,
                db_port,
                db_name,
                type(exc).__name__,
                err_code,
            )

            if not is_transient or attempt >= attempts:
                break

            delay = backoff_seconds[min(attempt - 1, len(backoff_seconds) - 1)]
            time.sleep(delay)

    raise DatabaseConnectionError(
        f"Could not establish TiDB Cloud connection to {db_host}:{db_port}/{db_name} "
        f"after {attempts} attempt(s): {type(last_error).__name__}"
    ) from last_error


def _ensure_doctor_id_columns(cursor, specs) -> None:
    """Idempotently ensures nullable doctor_id column, index, and FK across target tables."""
    table_names = [tbl for tbl, _, _ in specs]
    placeholders = ", ".join(["%s"] * len(table_names))

    cursor.execute(
        f"""
        SELECT TABLE_NAME
        FROM information_schema.COLUMNS
        WHERE TABLE_SCHEMA = DATABASE()
          AND TABLE_NAME IN ({placeholders})
          AND COLUMN_NAME = 'doctor_id'
        """,
        table_names,
    )
    cols_present = {row["TABLE_NAME"] for row in cursor.fetchall()}

    cursor.execute(
        f"""
        SELECT TABLE_NAME, INDEX_NAME
        FROM information_schema.STATISTICS
        WHERE TABLE_SCHEMA = DATABASE()
          AND TABLE_NAME IN ({placeholders})
        """,
        table_names,
    )
    indexes_present = {(row["TABLE_NAME"], row["INDEX_NAME"]) for row in cursor.fetchall()}

    cursor.execute(
        f"""
        SELECT TABLE_NAME, CONSTRAINT_NAME
        FROM information_schema.TABLE_CONSTRAINTS
        WHERE TABLE_SCHEMA = DATABASE()
          AND TABLE_NAME IN ({placeholders})
          AND CONSTRAINT_TYPE = 'FOREIGN KEY'
        """,
        table_names,
    )
    fks_present = {(row["TABLE_NAME"], row["CONSTRAINT_NAME"]) for row in cursor.fetchall()}

    for table_name, index_name, fk_name in specs:
        if table_name not in cols_present:
            cursor.execute(f"""
                ALTER TABLE `{table_name}`
                ADD COLUMN `doctor_id` BIGINT NULL DEFAULT NULL
            """)
            logger.info("[Migration] Added nullable doctor_id column to %s", table_name)

        if (table_name, index_name) not in indexes_present:
            cursor.execute(f"""
                ALTER TABLE `{table_name}`
                ADD INDEX `{index_name}` (`doctor_id`)
            """)
            logger.info("[Migration] Added index %s on %s(doctor_id)", index_name, table_name)

        if (table_name, fk_name) not in fks_present:
            try:
                cursor.execute(f"""
                    ALTER TABLE `{table_name}`
                    ADD CONSTRAINT `{fk_name}`
                    FOREIGN KEY (`doctor_id`) REFERENCES `doctors` (`id`)
                    ON DELETE SET NULL
                    ON UPDATE CASCADE
                """)
                logger.info("[Migration] Added foreign key %s on %s(doctor_id)", fk_name, table_name)
            except Exception as fk_err:
                logger.warning(
                    "[Migration Warning] Could not add FK %s on %s (%s)",
                    fk_name,
                    table_name,
                    type(fk_err).__name__,
                )


def init_db():
    """Verifies required TiDB tables, ensures doctors table, and applies safe schema migrations."""

    required_tables = [
        "patients",
        "patient_visits",
        "prediction_history",
        "patient_recommendations"
    ]

    conn = get_db_connection()

    try:
        with conn.cursor() as cursor:
            for table in required_tables:
                cursor.execute(f"SELECT 1 FROM `{table}` LIMIT 0")

            cursor.execute("""
                CREATE TABLE IF NOT EXISTS doctors (
                    id BIGINT AUTO_INCREMENT PRIMARY KEY,
                    full_name VARCHAR(120) NOT NULL,
                    username VARCHAR(80) NOT NULL UNIQUE,
                    email VARCHAR(160) NOT NULL UNIQUE,
                    password_hash VARCHAR(255) NOT NULL,
                    specialty VARCHAR(120) NULL,
                    created_at DATETIME NOT NULL,
                    last_login_at DATETIME NULL
                )
            """)

            _ensure_doctor_id_columns(
                cursor,
                [
                    ("prediction_history", "idx_prediction_doctor", "fk_prediction_history_doctor"),
                    ("patients", "idx_patients_doctor", "fk_patients_doctor"),
                    ("patient_visits", "idx_patient_visits_doctor", "fk_patient_visits_doctor"),
                    ("patient_recommendations", "idx_patient_recommendations_doctor", "fk_patient_recommendations_doctor"),
                ],
            )

        conn.commit()
        print("[Database] TiDB Cloud connected. All required tables verified.")

    except Exception:
        try:
            conn.rollback()
        except Exception:
            pass
        raise

    finally:
        close_connection_safely(conn)


# ==============================================================================
# TIMESTAMP HELPERS
# ==============================================================================

def get_utc_now():
    """Returns current UTC time as a naive datetime for database storage."""
    return datetime.now(timezone.utc).replace(tzinfo=None)


def format_utc_to_ist(utc_value) -> str:
    """Converts a UTC database timestamp into Indian Standard Time."""

    if not utc_value:
        return ""

    try:
        if isinstance(utc_value, datetime):
            dt_utc = utc_value

            if dt_utc.tzinfo is None:
                dt_utc = dt_utc.replace(tzinfo=timezone.utc)
            else:
                dt_utc = dt_utc.astimezone(timezone.utc)

        else:
            clean_str = (
                str(utc_value)
                .replace("T", " ")
                .replace("Z", "")
                .strip()
            )

            if "." in clean_str:
                clean_str = clean_str.split(".")[0]

            dt_utc = datetime.strptime(
                clean_str, "%Y-%m-%d %H:%M:%S"
            ).replace(tzinfo=timezone.utc)

        return dt_utc.astimezone(IST_OFFSET).strftime(
            "%d %b %Y, %I:%M:%S %p IST"
        )

    except Exception:
        return str(utc_value)


def timestamp_to_string(value) -> str:
    """Converts a database timestamp into a consistent string."""

    if isinstance(value, datetime):
        return value.strftime("%Y-%m-%d %H:%M:%S")

    return str(value) if value else ""


def parse_clinical_json(value) -> Dict[str, Any]:
    """Converts TiDB JSON values into Python dictionaries."""

    if isinstance(value, dict):
        return value

    if isinstance(value, str):
        return json.loads(value)

    return {}


# ==============================================================================
# PREDICTION HISTORY
# ==============================================================================

def save_prediction(
    patient_id: int,
    risk_percentage: float,
    risk_status: str,
    visit_id: Optional[int] = None,
    doctor_id: Optional[int] = None
) -> Optional[int]:
    """Saves every successful prediction with the authenticated doctor's ID."""

    conn = get_db_connection()

    try:
        now_utc = get_utc_now()

        with conn.cursor() as cursor:
            cursor.execute("""
                INSERT INTO prediction_history (
                    patient_id,
                    visit_id,
                    doctor_id,
                    searched_at,
                    risk_percentage,
                    risk_status
                )
                VALUES (%s, %s, %s, %s, %s, %s)
            """, (
                int(patient_id),
                int(visit_id) if visit_id is not None else None,
                int(doctor_id) if doctor_id is not None else None,
                now_utc,
                round(float(risk_percentage), 2),
                str(risk_status)
            ))

            prediction_id = cursor.lastrowid

        conn.commit()
        return prediction_id

    except Exception as e:
        try:
            conn.rollback()
        except Exception:
            pass
        logger.warning("[Database Error] Could not save prediction: %s", type(e).__name__)
        return None

    finally:
        close_connection_safely(conn)


def get_prediction_history(
    patient_id: Optional[int] = None,
    risk_status: Optional[str] = None,
    sort_by: str = "newest",
    limit: int = 500,
    doctor_id: Optional[int] = None
) -> List[Dict[str, Any]]:
    """Retrieves and filters full prediction audit records, scoped by doctor_id when provided."""

    conn = get_db_connection()

    try:
        query = """
            SELECT
                id,
                patient_id,
                visit_id,
                doctor_id,
                searched_at,
                risk_percentage,
                risk_status
            FROM prediction_history
            WHERE 1=1
        """

        params = []

        if doctor_id is not None:
            query += " AND doctor_id = %s"
            params.append(int(doctor_id))

        if patient_id is not None and int(patient_id) > 0:
            query += " AND patient_id = %s"
            params.append(int(patient_id))

        if risk_status and risk_status.lower() in ["high", "low"]:
            query += " AND LOWER(risk_status) = %s"
            params.append(risk_status.lower())

        if sort_by == "oldest":
            query += " ORDER BY id ASC"
        elif sort_by in ["risk-desc", "highest-risk"]:
            query += " ORDER BY risk_percentage DESC, id DESC"
        elif sort_by in ["risk-asc", "lowest-risk"]:
            query += " ORDER BY risk_percentage ASC, id DESC"
        else:
            query += " ORDER BY id DESC"

        query += " LIMIT %s"
        params.append(max(1, min(int(limit), 5000)))

        with conn.cursor() as cursor:
            cursor.execute(query, params)
            rows = cursor.fetchall()

            visit_ids = sorted({
                int(row["visit_id"])
                for row in rows
                if row.get("visit_id") is not None
            })

            visit_encounter_map = {}

            if visit_ids:
                placeholders = ", ".join(["%s"] * len(visit_ids))

                cursor.execute(
                    f"""
                        SELECT id, encounter_id
                        FROM patient_visits
                        WHERE id IN ({placeholders})
                    """,
                    visit_ids
                )

                for visit_row in cursor.fetchall():
                    visit_encounter_map[int(visit_row["id"])] = int(
                        visit_row["encounter_id"]
                    )

        records = []

        for row in rows:
            raw_ts = timestamp_to_string(row["searched_at"])
            vid = row["visit_id"]

            records.append({
                "id": row["id"],
                "prediction_id": f"PRED_{int(row['id']):04d}",
                "patient_id": row["patient_id"],
                "visit_id": vid,
                "doctor_id": int(row["doctor_id"]) if row.get("doctor_id") is not None else None,
                "encounter_id": (
                    visit_encounter_map.get(int(vid))
                    if vid is not None else None
                ),
                "searched_at": raw_ts,
                "searched_at_utc": raw_ts.replace(" ", "T") + "Z",
                "searched_at_ist": format_utc_to_ist(row["searched_at"]),
                "risk_percentage": float(row["risk_percentage"]),
                "risk_status": str(row["risk_status"])
            })

        return records

    finally:
        close_connection_safely(conn)


def get_dashboard_summary(doctor_id: int) -> Dict[str, Any]:
    """
    Computes doctor-specific dashboard statistics using only the latest prediction
    per unique patient (ordered by searched_at DESC, id DESC) and threshold 46.0%.
    Records with doctor_id IS NULL or belonging to other doctors are excluded.
    """

    conn = get_db_connection()

    try:
        with conn.cursor() as cursor:
            cursor.execute("""
                SELECT COUNT(*) AS total_evals
                FROM prediction_history
                WHERE doctor_id = %s
            """, (int(doctor_id),))
            total_evals = int(cursor.fetchone()["total_evals"] or 0)

            cursor.execute("""
                WITH ranked_predictions AS (
                    SELECT
                        id,
                        patient_id,
                        visit_id,
                        searched_at,
                        risk_percentage,
                        risk_status,
                        ROW_NUMBER() OVER (
                            PARTITION BY patient_id
                            ORDER BY searched_at DESC, id DESC
                        ) AS rn
                    FROM prediction_history
                    WHERE doctor_id = %s
                )
                SELECT
                    id,
                    patient_id,
                    visit_id,
                    searched_at,
                    risk_percentage,
                    risk_status
                FROM ranked_predictions
                WHERE rn = 1
                ORDER BY searched_at ASC, id ASC
            """, (int(doctor_id),))
            latest_rows = cursor.fetchall()

        unique_patients = len(latest_rows)
        high_risk_count = 0
        low_risk_count = 0
        risk_sum = 0.0
        latest_patient_predictions = []

        for row in latest_rows:
            pct = float(row["risk_percentage"])
            is_high = pct >= 46.0
            if is_high:
                high_risk_count += 1
            else:
                low_risk_count += 1
            risk_sum += pct

            raw_ts = timestamp_to_string(row["searched_at"])
            latest_patient_predictions.append({
                "id": int(row["id"]),
                "prediction_id": f"PRED_{int(row['id']):04d}",
                "patient_id": int(row["patient_id"]),
                "visit_id": int(row["visit_id"]) if row.get("visit_id") is not None else None,
                "searched_at": raw_ts,
                "searched_at_ist": format_utc_to_ist(row["searched_at"]),
                "risk_percentage": pct,
                "risk_status": "High" if is_high else "Low",
            })

        avg_risk = round(risk_sum / unique_patients, 2) if unique_patients > 0 else 0.0
        high_pct = round((high_risk_count / unique_patients) * 100.0, 1) if unique_patients > 0 else 0.0
        low_pct = round((low_risk_count / unique_patients) * 100.0, 1) if unique_patients > 0 else 0.0

        return {
            "doctor_id": int(doctor_id),
            "unique_patients": unique_patients,
            "total_records": unique_patients,
            "total_evaluations": total_evals,
            "high_risk_count": high_risk_count,
            "low_risk_count": low_risk_count,
            "high_risk_percentage": high_pct,
            "low_risk_percentage": low_pct,
            "average_risk_percentage": avg_risk,
            "latest_patient_predictions": latest_patient_predictions,
        }

    finally:
        close_connection_safely(conn)


def get_audit_summary(doctor_id: Optional[int] = None) -> Dict[str, Any]:
    """Returns full-evaluation audit statistics, scoped by doctor_id when provided."""

    conn = get_db_connection()

    try:
        query = """
            SELECT
                COUNT(*) AS total,
                SUM(
                    CASE
                        WHEN risk_percentage >= 46.0
                        THEN 1 ELSE 0
                    END
                ) AS high_count,
                SUM(
                    CASE
                        WHEN risk_percentage < 46.0
                        THEN 1 ELSE 0
                    END
                ) AS low_count,
                AVG(risk_percentage) AS average_risk
            FROM prediction_history
        """
        params = []
        if doctor_id is not None:
            query += " WHERE doctor_id = %s"
            params.append(int(doctor_id))

        with conn.cursor() as cursor:
            cursor.execute(query, params)
            row = cursor.fetchone()

        return {
            "total_records": int(row["total"] or 0),
            "total_evaluations": int(row["total"] or 0),
            "high_risk_count": int(row["high_count"] or 0),
            "low_risk_count": int(row["low_count"] or 0),
            "average_risk_percentage": round(
                float(row["average_risk"] or 0), 2
            )
        }

    finally:
        close_connection_safely(conn)


# ==============================================================================
# PATIENT RECOMMENDATIONS
# ==============================================================================

def save_recommendation(
    patient_id: int,
    primary_recommendation: str,
    additional_recommendation: Optional[str] = None,
    status: str = "Sent",
    doctor_id: Optional[int] = None
) -> Dict[str, Any]:

    conn = get_db_connection()

    try:
        now_utc = get_utc_now()

        primary_clean = str(primary_recommendation).strip()

        additional_clean = (
            additional_recommendation.strip()
            if additional_recommendation else None
        )

        with conn.cursor() as cursor:
            cursor.execute("""
                INSERT INTO patient_recommendations (
                    patient_id,
                    doctor_id,
                    primary_recommendation,
                    additional_recommendation,
                    sent_at,
                    status
                )
                VALUES (%s, %s, %s, %s, %s, %s)
            """, (
                int(patient_id),
                int(doctor_id) if doctor_id is not None else None,
                primary_clean,
                additional_clean,
                now_utc,
                str(status)
            ))

            rec_id = cursor.lastrowid

        conn.commit()

        return {
            "id": rec_id,
            "patient_id": int(patient_id),
            "doctor_id": int(doctor_id) if doctor_id is not None else None,
            "primary_recommendation": primary_clean,
            "additional_recommendation": additional_clean,
            "sent_at": timestamp_to_string(now_utc),
            "sent_at_ist": format_utc_to_ist(now_utc),
            "status": str(status)
        }

    except Exception:
        conn.rollback()
        raise

    finally:
        close_connection_safely(conn)


def get_patient_recommendations(
    patient_id: Optional[int] = None,
    limit: int = 50,
    doctor_id: Optional[int] = None
) -> List[Dict[str, Any]]:

    conn = get_db_connection()

    try:
        query = """
            SELECT
                id,
                patient_id,
                doctor_id,
                primary_recommendation,
                additional_recommendation,
                sent_at,
                status
            FROM patient_recommendations
            WHERE 1=1
        """

        params = []

        if doctor_id is not None:
            query += " AND doctor_id = %s"
            params.append(int(doctor_id))

        if patient_id is not None and int(patient_id) > 0:
            query += " AND patient_id = %s"
            params.append(int(patient_id))

        query += " ORDER BY id DESC LIMIT %s"
        params.append(max(1, min(int(limit), 5000)))

        with conn.cursor() as cursor:
            cursor.execute(query, params)
            rows = cursor.fetchall()

        results = []

        for row in rows:
            results.append({
                "id": row["id"],
                "patient_id": row["patient_id"],
                "doctor_id": int(row["doctor_id"]) if row.get("doctor_id") is not None else None,
                "primary_recommendation": row["primary_recommendation"],
                "additional_recommendation": row["additional_recommendation"],
                "sent_at": timestamp_to_string(row["sent_at"]),
                "sent_at_ist": format_utc_to_ist(row["sent_at"]),
                "status": row["status"]
            })

        return results

    finally:
        close_connection_safely(conn)


# ==============================================================================
# PATIENT MASTER RECORDS
# ==============================================================================

def get_patient_ownership(patient_id: int) -> Dict[str, Any]:
    """Returns {'exists': bool, 'doctor_id': Optional[int]} for a patient in TiDB."""

    conn = get_db_connection()

    try:
        with conn.cursor() as cursor:
            cursor.execute("""
                SELECT doctor_id
                FROM patients
                WHERE patient_id = %s
                LIMIT 1
            """, (int(patient_id),))
            row = cursor.fetchone()
            if not row:
                return {"exists": False, "doctor_id": None}
            return {
                "exists": True,
                "doctor_id": int(row["doctor_id"]) if row.get("doctor_id") is not None else None,
            }

    finally:
        close_connection_safely(conn)

def patient_exists_in_db(patient_id: int) -> bool:
    """Checks whether a patient exists in the central patients table."""

    conn = get_db_connection()

    try:
        with conn.cursor() as cursor:
            cursor.execute("""
                SELECT 1
                FROM patients
                WHERE patient_id = %s
                LIMIT 1
            """, (int(patient_id),))

            return cursor.fetchone() is not None

    finally:
        close_connection_safely(conn)


def get_next_generated_patient_id(base_start: int = 90000001) -> int:
    """Returns the next available generated patient ID."""

    conn = get_db_connection()

    try:
        with conn.cursor() as cursor:
            cursor.execute("""
                SELECT MAX(patient_id) AS max_id
                FROM patients
                WHERE patient_id >= %s
            """, (int(base_start),))

            row = cursor.fetchone()
            max_id = row["max_id"]

            return (
                int(max_id) + 1
                if max_id is not None
                else int(base_start)
            )

    finally:
        close_connection_safely(conn)


def get_next_encounter_id(patient_id: int) -> int:
    """Generates the next encounter ID for an existing patient."""

    conn = get_db_connection()

    try:
        with conn.cursor() as cursor:
            cursor.execute("""
                SELECT MAX(encounter_id) AS max_encounter
                FROM patient_visits
                WHERE patient_id = %s
            """, (int(patient_id),))

            row = cursor.fetchone()
            max_encounter = row["max_encounter"]

            if max_encounter is None:
                return int(patient_id) * 10 + 1

            return int(max_encounter) + 1

    finally:
        close_connection_safely(conn)


# ==============================================================================
# PATIENT REGISTRATION AND VISITS
# ==============================================================================

def save_patient(
    patient_id: int,
    encounter_id: int,
    clinical_data: Dict[str, Any],
    patient_name: Optional[str] = None,
    doctor_id: Optional[int] = None
) -> Dict[str, Any]:
    """Saves or updates a patient master record and creates a separate visit owned by doctor_id."""

    conn = get_db_connection()

    try:
        now_utc = get_utc_now()

        clean_name = (
            patient_name.strip()
            if patient_name and patient_name.strip()
            else None
        )

        payload = dict(clinical_data)
        payload["patient_nbr"] = int(patient_id)
        payload["encounter_id"] = int(encounter_id)

        clinical_json = json.dumps(payload, default=str)
        clean_doctor_id = int(doctor_id) if doctor_id is not None else None

        with conn.cursor() as cursor:

            cursor.execute("""
                INSERT INTO patients (
                    patient_id,
                    patient_name,
                    doctor_id,
                    created_at,
                    updated_at
                )
                VALUES (%s, %s, %s, %s, %s)
                ON DUPLICATE KEY UPDATE
                    patient_name = COALESCE(
                        VALUES(patient_name),
                        patient_name
                    ),
                    doctor_id = COALESCE(doctor_id, VALUES(doctor_id)),
                    updated_at = VALUES(updated_at)
            """, (
                int(patient_id),
                clean_name,
                clean_doctor_id,
                now_utc,
                now_utc
            ))

            cursor.execute("""
                SELECT
                    id,
                    patient_id,
                    patient_name,
                    doctor_id,
                    created_at
                FROM patients
                WHERE patient_id = %s
            """, (int(patient_id),))

            patient_row = cursor.fetchone()

            cursor.execute("""
                INSERT INTO patient_visits (
                    patient_id,
                    encounter_id,
                    doctor_id,
                    clinical_json,
                    created_at
                )
                VALUES (%s, %s, %s, %s, %s)
            """, (
                int(patient_id),
                int(encounter_id),
                clean_doctor_id,
                clinical_json,
                now_utc
            ))

            visit_id = cursor.lastrowid

        conn.commit()

        return {
            "id": patient_row["id"],
            "patient_id": int(patient_id),
            "encounter_id": int(encounter_id),
            "visit_id": visit_id,
            "doctor_id": int(patient_row["doctor_id"]) if patient_row.get("doctor_id") is not None else None,
            "patient_name": patient_row["patient_name"],
            "clinical_data": payload,
            "created_at": timestamp_to_string(now_utc),
            "created_at_ist": format_utc_to_ist(now_utc),
            "source": "database"
        }

    except Exception:
        conn.rollback()
        raise

    finally:
        close_connection_safely(conn)


def get_patient_by_id(
    patient_id: int,
    encounter_id: Optional[int] = None
) -> Optional[Dict[str, Any]]:
    """Retrieves a specific encounter or the patient's latest saved visit."""

    conn = get_db_connection()

    try:
        with conn.cursor() as cursor:

            cursor.execute("""
                SELECT
                    id,
                    patient_id,
                    patient_name,
                    doctor_id,
                    created_at AS patient_created_at
                FROM patients
                WHERE patient_id = %s
                LIMIT 1
            """, (int(patient_id),))

            patient_row = cursor.fetchone()

            if not patient_row:
                return None

            if encounter_id is not None:
                cursor.execute("""
                    SELECT
                        id AS visit_id,
                        encounter_id,
                        clinical_json,
                        created_at AS visit_created_at
                    FROM patient_visits
                    WHERE patient_id = %s
                      AND encounter_id = %s
                    ORDER BY id DESC
                    LIMIT 1
                """, (int(patient_id), int(encounter_id)))

            else:
                cursor.execute("""
                    SELECT
                        id AS visit_id,
                        encounter_id,
                        clinical_json,
                        created_at AS visit_created_at
                    FROM patient_visits
                    WHERE patient_id = %s
                    ORDER BY id DESC
                    LIMIT 1
                """, (int(patient_id),))

            visit_row = cursor.fetchone()

        if not visit_row:
            return None

        clinical_data = parse_clinical_json(visit_row["clinical_json"])
        created_at = visit_row["visit_created_at"]

        return {
            "id": patient_row["id"],
            "patient_id": int(patient_row["patient_id"]),
            "encounter_id": int(visit_row["encounter_id"]),
            "visit_id": int(visit_row["visit_id"]),
            "doctor_id": int(patient_row["doctor_id"]) if patient_row.get("doctor_id") is not None else None,
            "patient_name": patient_row["patient_name"],
            "clinical_data": clinical_data,
            "created_at": timestamp_to_string(created_at),
            "created_at_ist": format_utc_to_ist(created_at),
            "source": "database"
        }

    finally:
        close_connection_safely(conn)


def get_patient_visits(
    patient_id: int,
    limit: int = 100
) -> List[Dict[str, Any]]:
    """Returns the saved visits for one patient, newest first."""

    conn = get_db_connection()

    try:
        with conn.cursor() as cursor:
            cursor.execute("""
                SELECT
                    v.id AS visit_id,
                    v.patient_id,
                    v.encounter_id,
                    v.clinical_json,
                    v.created_at AS visit_created_at,
                    p.patient_name
                FROM patient_visits v
                INNER JOIN patients p
                    ON p.patient_id = v.patient_id
                WHERE v.patient_id = %s
                ORDER BY v.id DESC
                LIMIT %s
            """, (
                int(patient_id),
                max(1, min(int(limit), 5000))
            ))

            rows = cursor.fetchall()

        results = []

        for row in rows:
            clinical_data = parse_clinical_json(row["clinical_json"])

            results.append({
                "visit_id": int(row["visit_id"]),
                "patient_id": int(row["patient_id"]),
                "encounter_id": int(row["encounter_id"]),
                "patient_name": row["patient_name"],
                "clinical_data": clinical_data,
                "created_at": timestamp_to_string(row["visit_created_at"]),
                "created_at_ist": format_utc_to_ist(row["visit_created_at"]),
                "source": "database"
            })

        return results

    finally:
        close_connection_safely(conn)


def get_all_saved_patients(
    limit: int = 100,
    doctor_id: Optional[int] = None
) -> List[Dict[str, Any]]:
    """Lists saved patients owned by the authenticated doctor with their latest visit details."""

    conn = get_db_connection()

    try:
        with conn.cursor() as cursor:

            query = """
                SELECT
                    id,
                    patient_id,
                    patient_name,
                    doctor_id,
                    created_at AS patient_created_at
                FROM patients
            """
            params = []
            if doctor_id is not None:
                query += " WHERE doctor_id = %s"
                params.append(int(doctor_id))
            query += " ORDER BY id DESC LIMIT %s"
            params.append(max(1, min(int(limit), 5000)))

            cursor.execute(query, params)

            patient_rows = cursor.fetchall()

            if not patient_rows:
                return []

            patient_ids = [
                int(row["patient_id"])
                for row in patient_rows
            ]

            placeholders = ", ".join(["%s"] * len(patient_ids))

            query = f"""
                SELECT
                    id,
                    patient_id,
                    encounter_id,
                    clinical_json,
                    created_at AS visit_created_at
                FROM patient_visits
                WHERE patient_id IN ({placeholders})
                ORDER BY patient_id ASC, id DESC
            """

            cursor.execute(query, patient_ids)
            visit_rows = cursor.fetchall()

        latest_visits = {}

        for visit in visit_rows:
            pid = int(visit["patient_id"])

            if pid not in latest_visits:
                latest_visits[pid] = visit

        results = []

        for patient in patient_rows:

            pid = int(patient["patient_id"])
            visit = latest_visits.get(pid)

            if visit:
                clinical_data = parse_clinical_json(visit["clinical_json"])
                created_at = visit["visit_created_at"]
                encounter_id = visit["encounter_id"]
                visit_id = visit["id"]

            else:
                clinical_data = {}
                created_at = patient["patient_created_at"]
                encounter_id = None
                visit_id = None

            results.append({
                "id": patient["id"],
                "patient_id": pid,
                "encounter_id": encounter_id,
                "visit_id": visit_id,
                "patient_name": patient["patient_name"],
                "gender": clinical_data.get("gender"),
                "age": clinical_data.get("age"),
                "race": clinical_data.get("race"),
                "time_in_hospital": clinical_data.get("time_in_hospital"),
                "diag_1": clinical_data.get("diag_1"),
                "number_inpatient": clinical_data.get("number_inpatient"),
                "created_at": timestamp_to_string(created_at),
                "created_at_ist": format_utc_to_ist(created_at),
                "source": "database"
            })

        return results

    finally:
        close_connection_safely(conn)


# ==============================================================================
# DOCTOR AUTHENTICATION
# ==============================================================================

def create_doctor(
    full_name: str,
    username: str,
    email: str,
    password_hash: str,
    specialty: Optional[str] = None
) -> Dict[str, Any]:
    """Creates a new doctor account in TiDB Cloud."""

    conn = get_db_connection()

    try:
        now_utc = get_utc_now()
        clean_name = full_name.strip()
        clean_username = username.strip().lower()
        clean_email = email.strip().lower()
        clean_specialty = specialty.strip() if specialty and specialty.strip() else None

        with conn.cursor() as cursor:
            cursor.execute("""
                INSERT INTO doctors (
                    full_name,
                    username,
                    email,
                    password_hash,
                    specialty,
                    created_at
                )
                VALUES (%s, %s, %s, %s, %s, %s)
            """, (
                clean_name,
                clean_username,
                clean_email,
                password_hash,
                clean_specialty,
                now_utc
            ))
            doctor_id = cursor.lastrowid

        conn.commit()

        return {
            "id": int(doctor_id),
            "full_name": clean_name,
            "username": clean_username,
            "email": clean_email,
            "specialty": clean_specialty,
            "created_at": timestamp_to_string(now_utc)
        }

    except Exception:
        try:
            conn.rollback()
        except Exception:
            pass
        raise

    finally:
        close_connection_safely(conn)


def get_doctor_by_identifier(identifier: str) -> Optional[Dict[str, Any]]:
    """Finds a doctor account by email or username (case-insensitive)."""

    clean = str(identifier).strip().lower()
    if not clean:
        return None

    conn = get_db_connection()

    try:
        with conn.cursor() as cursor:
            cursor.execute("""
                SELECT
                    id,
                    full_name,
                    username,
                    email,
                    password_hash,
                    specialty,
                    created_at,
                    last_login_at
                FROM doctors
                WHERE LOWER(email) = %s OR LOWER(username) = %s
                LIMIT 1
            """, (clean, clean))
            return cursor.fetchone()

    finally:
        close_connection_safely(conn)


def get_doctor_by_id(doctor_id: int) -> Optional[Dict[str, Any]]:
    """Retrieves public doctor profile by ID."""

    conn = get_db_connection()

    try:
        with conn.cursor() as cursor:
            cursor.execute("""
                SELECT
                    id,
                    full_name,
                    username,
                    email,
                    specialty,
                    created_at,
                    last_login_at
                FROM doctors
                WHERE id = %s
                LIMIT 1
            """, (int(doctor_id),))
            row = cursor.fetchone()

        if not row:
            return None

        return {
            "id": int(row["id"]),
            "full_name": row["full_name"],
            "username": row["username"],
            "email": row["email"],
            "specialty": row["specialty"],
            "created_at": timestamp_to_string(row["created_at"]),
            "last_login_at": timestamp_to_string(row["last_login_at"])
        }

    finally:
        close_connection_safely(conn)


def update_doctor_last_login(doctor_id: int) -> None:
    """Updates last_login_at timestamp for a doctor without failing login on transient errors."""

    conn = None

    try:
        conn = get_db_connection()
        now_utc = get_utc_now()
        with conn.cursor() as cursor:
            cursor.execute("""
                UPDATE doctors
                SET last_login_at = %s
                WHERE id = %s
            """, (now_utc, int(doctor_id)))
        conn.commit()
    except Exception as exc:
        if conn is not None:
            try:
                conn.rollback()
            except Exception:
                pass
        logger.warning(
            "[Database Warning] Could not update last_login_at for doctor_id=%s (%s)",
            doctor_id,
            type(exc).__name__,
        )
    finally:
        close_connection_safely(conn)


# ==============================================================================
# INITIALIZE / VERIFY DATABASE ON MODULE IMPORT
# ==============================================================================

init_db()
