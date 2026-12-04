
import json
import sqlite3
import time

from datetime import datetime
from zoneinfo import ZoneInfo

from urllib.request import Request, urlopen
from urllib.error import URLError, HTTPError


# ==========================================
# CONFIGURATION
# ==========================================

API_URL = (
    "https://hospital-readmission-pred.onrender.com"
    "/audit-trail?limit=1000"
)

DB_PATH = "database/hospital_readmission.db"

SYNC_INTERVAL = 30

IST = ZoneInfo("Asia/Kolkata")


# ==========================================
# CONVERT UTC TO IST
# ==========================================

def convert_to_ist(record):

    utc_value = record.get("searched_at_utc")

    if utc_value:
        dt = datetime.fromisoformat(
            utc_value.replace("Z", "+00:00")
        )

    else:
        # Fallback if API does not provide searched_at_utc
        dt = datetime.fromisoformat(
            record["searched_at"]
        )

        # Treat a timestamp without timezone as UTC
        from datetime import timezone
        dt = dt.replace(tzinfo=timezone.utc)

    return (
        dt.astimezone(IST)
        .strftime("%Y-%m-%d %H:%M:%S")
    )


# ==========================================
# DATABASE INITIALIZATION
# ==========================================

def initialize_sync_table(cursor):

    cursor.execute("""
        CREATE TABLE IF NOT EXISTS render_sync_log (
            prediction_id TEXT PRIMARY KEY
        )
    """)

    # Add local_record_id if this is an older sync table
    cursor.execute(
        "PRAGMA table_info(render_sync_log)"
    )

    columns = [
        column[1] for column in cursor.fetchall()
    ]

    if "local_record_id" not in columns:
        cursor.execute("""
            ALTER TABLE render_sync_log
            ADD COLUMN local_record_id INTEGER
        """)


# ==========================================
# SYNCHRONIZATION
# ==========================================

def sync_predictions():

    conn = None

    try:

        # Fetch data from Render
        request = Request(
            API_URL,
            headers={
                "User-Agent": "CavaPlus-Local-Sync"
            }
        )

        with urlopen(request, timeout=45) as response:
            data = json.loads(
                response.read().decode("utf-8")
            )

        if data.get("status") != "success":
            print("API did not return success.")
            return

        records = data.get("records", [])

        # Connect to local database
        conn = sqlite3.connect(DB_PATH)
        cursor = conn.cursor()

        initialize_sync_table(cursor)

        imported = 0
        corrected = 0

        # Oldest records first
        for record in reversed(records):

            prediction_id = record.get("prediction_id")

            if not prediction_id:
                continue

            patient_id = record["patient_id"]
            risk_percentage = record["risk_percentage"]
            risk_status = record["risk_status"]

            ist_time = convert_to_ist(record)

            # Check whether this prediction was synced before
            cursor.execute("""
                SELECT local_record_id
                FROM render_sync_log
                WHERE prediction_id = ?
            """, (prediction_id,))

            existing = cursor.fetchone()

            if existing:

                local_record_id = existing[0]

                # Correct an existing imported record
                if local_record_id is not None:

                    cursor.execute("""
                        UPDATE prediction_history
                        SET searched_at = ?
                        WHERE id = ?
                    """, (ist_time, local_record_id))

                    corrected += cursor.rowcount

                else:

                    # Recover mapping for records imported
                    # by the older version of the script
                    old_utc_time = record.get("searched_at")

                    cursor.execute("""
                        SELECT id
                        FROM prediction_history
                        WHERE patient_id = ?
                        AND risk_percentage = ?
                        AND risk_status = ?
                        AND searched_at = ?
                        ORDER BY id DESC
                        LIMIT 1
                    """, (
                        patient_id,
                        risk_percentage,
                        risk_status,
                        old_utc_time
                    ))

                    match = cursor.fetchone()

                    if match:

                        local_record_id = match[0]

                        cursor.execute("""
                            UPDATE prediction_history
                            SET searched_at = ?
                            WHERE id = ?
                        """, (ist_time, local_record_id))

                        cursor.execute("""
                            UPDATE render_sync_log
                            SET local_record_id = ?
                            WHERE prediction_id = ?
                        """, (
                            local_record_id,
                            prediction_id
                        ))

                        corrected += 1

                continue

            # Insert a new prediction using IST
            cursor.execute("""
                INSERT INTO prediction_history
                (
                    patient_id,
                    searched_at,
                    risk_percentage,
                    risk_status
                )
                VALUES (?, ?, ?, ?)
            """, (
                patient_id,
                ist_time,
                risk_percentage,
                risk_status
            ))

            local_record_id = cursor.lastrowid

            # Save Render ID to prevent duplicates
            cursor.execute("""
                INSERT INTO render_sync_log
                (
                    prediction_id,
                    local_record_id
                )
                VALUES (?, ?)
            """, (
                prediction_id,
                local_record_id
            ))

            imported += 1

        conn.commit()

        print(
            f"SYNC OK | Imported: {imported} "
            f"| Timestamp corrections: {corrected}"
        )

    except (HTTPError, URLError, TimeoutError) as error:

        print("Connection problem:", error)

    except Exception as error:

        if conn:
            conn.rollback()

        print("Synchronization error:", error)

    finally:

        if conn:
            conn.close()


# ==========================================
# MAIN PROGRAM
# ==========================================

if __name__ == "__main__":

    print("=" * 45)
    print("       Cava+ LOCAL DATABASE SYNC")
    print("=" * 45)

    print("Timezone: IST")
    print("Checking Render every 30 seconds.")
    print("Press CTRL + C to stop.\n")

    try:

        while True:

            sync_predictions()

            time.sleep(SYNC_INTERVAL)

    except KeyboardInterrupt:

        print("\nCava+ synchronization stopped.")
