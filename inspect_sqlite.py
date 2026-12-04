
import sqlite3

connection = sqlite3.connect("database/hospital_readmission.db")
cursor = connection.cursor()

print("\n===== PATIENTS =====")
cursor.execute("""
    SELECT patient_id, encounter_id
    FROM patients
""")
for row in cursor.fetchall():
    print(row)

print("\n===== PREDICTION HISTORY =====")
cursor.execute("""
    SELECT id, patient_id, risk_percentage, risk_status
    FROM prediction_history
    ORDER BY id
""")
for row in cursor.fetchall():
    print(row)

print("\n===== RECOMMENDATIONS =====")
cursor.execute("""
    SELECT id, patient_id, status
    FROM patient_recommendations
    ORDER BY id
""")
for row in cursor.fetchall():
    print(row)

print("\n===== RENDER SYNC LOG =====")
cursor.execute("""
    SELECT prediction_id, local_record_id
    FROM render_sync_log
""")
for row in cursor.fetchall():
    print(row)

connection.close()
print("\nInspection completed. No changes made.")
