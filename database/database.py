
# ==============================================================================
# CAVA+ — TiDB CLOUD DATABASE MODULE
# Central database connection, patient visits, audit history and recommendations
# ==============================================================================

import os
import json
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


# ==============================================================================
# DATABASE CONNECTION
# ==============================================================================

def get_db_connection():
    """Creates a secure connection to TiDB Cloud using PyMySQL and SSL."""

    required_vars = [
        "DB_HOST", "DB_USER", "DB_PASSWORD", "DB_NAME", "DB_PORT"
    ]

    missing = [key for key in required_vars if not os.getenv(key)]

    if missing:
        raise RuntimeError(
            f"Missing database environment variables: {', '.join(missing)}"
        )

    ssl_ca = os.getenv("DB_SSL_CA")

    if not ssl_ca or not os.path.isfile(ssl_ca):
        raise RuntimeError(
            "TiDB SSL certificate not found. Check DB_SSL_CA in your .env file."
        )

    return pymysql.connect(
        host=os.getenv("DB_HOST"),
        user=os.getenv("DB_USER"),
        password=os.getenv("DB_PASSWORD"),
        database=os.getenv("DB_NAME"),
        port=int(os.getenv("DB_PORT")),
        cursorclass=DictCursor,
        autocommit=False,
        connect_timeout=15,
        read_timeout=30,
        write_timeout=30,
        charset="utf8mb4",
        ssl={"ca": ssl_ca},
        ssl_verify_cert=True,
        ssl_verify_identity=True
    )


def init_db():
    """Verifies that the four required TiDB tables exist and ensures doctors auth table exists."""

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

        conn.commit()
        print("[Database] TiDB Cloud connected. All required tables verified.")

    except Exception:
        conn.rollback()
        raise

    finally:
        conn.close()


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
    visit_id: Optional[int] = None
) -> Optional[int]:
    """Saves every successful prediction."""

    conn = get_db_connection()

    try:
        now_utc = get_utc_now()

        with conn.cursor() as cursor:
            cursor.execute("""
                INSERT INTO prediction_history (
                    patient_id,
                    visit_id,
                    searched_at,
                    risk_percentage,
                    risk_status
                )
                VALUES (%s, %s, %s, %s, %s)
            """, (
                int(patient_id),
                int(visit_id) if visit_id is not None else None,
                now_utc,
                round(float(risk_percentage), 2),
                str(risk_status)
            ))

            prediction_id = cursor.lastrowid

        conn.commit()
        return prediction_id

    except Exception as e:
        conn.rollback()
        print(f"[Database Error] Could not save prediction: {e}")
        return None

    finally:
        conn.close()


def get_prediction_history(
    patient_id: Optional[int] = None,
    risk_status: Optional[str] = None,
    sort_by: str = "newest",
    limit: int = 500
) -> List[Dict[str, Any]]:
    """Retrieves and filters prediction audit records."""

    conn = get_db_connection()

    try:
        query = """
            SELECT
                id,
                patient_id,
                visit_id,
                searched_at,
                risk_percentage,
                risk_status
            FROM prediction_history
            WHERE 1=1
        """

        params = []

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
        conn.close()


def get_audit_summary() -> Dict[str, Any]:
    """Returns prediction audit statistics."""

    conn = get_db_connection()

    try:
        with conn.cursor() as cursor:
            cursor.execute("""
                SELECT
                    COUNT(*) AS total,
                    SUM(
                        CASE
                            WHEN LOWER(risk_status) = 'high'
                                 OR risk_percentage >= 46.0
                            THEN 1 ELSE 0
                        END
                    ) AS high_count,
                    SUM(
                        CASE
                            WHEN LOWER(risk_status) = 'low'
                                 AND risk_percentage < 46.0
                            THEN 1 ELSE 0
                        END
                    ) AS low_count,
                    AVG(risk_percentage) AS average_risk
                FROM prediction_history
            """)

            row = cursor.fetchone()

        return {
            "total_records": int(row["total"] or 0),
            "high_risk_count": int(row["high_count"] or 0),
            "low_risk_count": int(row["low_count"] or 0),
            "average_risk_percentage": round(
                float(row["average_risk"] or 0), 2
            )
        }

    finally:
        conn.close()


# ==============================================================================
# PATIENT RECOMMENDATIONS
# ==============================================================================

def save_recommendation(
    patient_id: int,
    primary_recommendation: str,
    additional_recommendation: Optional[str] = None,
    status: str = "Sent"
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
                    primary_recommendation,
                    additional_recommendation,
                    sent_at,
                    status
                )
                VALUES (%s, %s, %s, %s, %s)
            """, (
                int(patient_id),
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
        conn.close()


def get_patient_recommendations(
    patient_id: Optional[int] = None,
    limit: int = 50
) -> List[Dict[str, Any]]:

    conn = get_db_connection()

    try:
        query = """
            SELECT
                id,
                patient_id,
                primary_recommendation,
                additional_recommendation,
                sent_at,
                status
            FROM patient_recommendations
        """

        params = []

        if patient_id is not None and int(patient_id) > 0:
            query += " WHERE patient_id = %s"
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
                "primary_recommendation": row["primary_recommendation"],
                "additional_recommendation": row["additional_recommendation"],
                "sent_at": timestamp_to_string(row["sent_at"]),
                "sent_at_ist": format_utc_to_ist(row["sent_at"]),
                "status": row["status"]
            })

        return results

    finally:
        conn.close()


# ==============================================================================
# PATIENT MASTER RECORDS
# ==============================================================================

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
        conn.close()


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
        conn.close()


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
        conn.close()


# ==============================================================================
# PATIENT REGISTRATION AND VISITS
# ==============================================================================

def save_patient(
    patient_id: int,
    encounter_id: int,
    clinical_data: Dict[str, Any],
    patient_name: Optional[str] = None
) -> Dict[str, Any]:
    """Saves or updates a patient master record and creates a separate visit."""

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

        with conn.cursor() as cursor:

            cursor.execute("""
                INSERT INTO patients (
                    patient_id,
                    patient_name,
                    created_at,
                    updated_at
                )
                VALUES (%s, %s, %s, %s)
                ON DUPLICATE KEY UPDATE
                    patient_name = COALESCE(
                        VALUES(patient_name),
                        patient_name
                    ),
                    updated_at = VALUES(updated_at)
            """, (
                int(patient_id),
                clean_name,
                now_utc,
                now_utc
            ))

            cursor.execute("""
                SELECT
                    id,
                    patient_id,
                    patient_name,
                    created_at
                FROM patients
                WHERE patient_id = %s
            """, (int(patient_id),))

            patient_row = cursor.fetchone()

            cursor.execute("""
                INSERT INTO patient_visits (
                    patient_id,
                    encounter_id,
                    clinical_json,
                    created_at
                )
                VALUES (%s, %s, %s, %s)
            """, (
                int(patient_id),
                int(encounter_id),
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
        conn.close()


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
            "patient_name": patient_row["patient_name"],
            "clinical_data": clinical_data,
            "created_at": timestamp_to_string(created_at),
            "created_at_ist": format_utc_to_ist(created_at),
            "source": "database"
        }

    finally:
        conn.close()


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
        conn.close()


def get_all_saved_patients(
    limit: int = 100
) -> List[Dict[str, Any]]:
    """Lists saved patients with their latest visit details."""

    conn = get_db_connection()

    try:
        with conn.cursor() as cursor:

            cursor.execute("""
                SELECT
                    id,
                    patient_id,
                    patient_name,
                    created_at AS patient_created_at
                FROM patients
                ORDER BY id DESC
                LIMIT %s
            """, (max(1, min(int(limit), 5000)),))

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
        conn.close()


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
        conn.rollback()
        raise

    finally:
        conn.close()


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
        conn.close()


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
        conn.close()


def update_doctor_last_login(doctor_id: int) -> None:
    """Updates last_login_at timestamp for a doctor."""

    conn = get_db_connection()

    try:
        now_utc = get_utc_now()
        with conn.cursor() as cursor:
            cursor.execute("""
                UPDATE doctors
                SET last_login_at = %s
                WHERE id = %s
            """, (now_utc, int(doctor_id)))
        conn.commit()
    except Exception:
        conn.rollback()
    finally:
        conn.close()


# ==============================================================================
# INITIALIZE / VERIFY DATABASE ON MODULE IMPORT
# ==============================================================================

init_db()
