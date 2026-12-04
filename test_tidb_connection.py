
import os
import pymysql
from dotenv import load_dotenv

# Load settings from .env
load_dotenv()

try:
    connection = pymysql.connect(
        host=os.getenv("DB_HOST"),
        port=int(os.getenv("DB_PORT", "4000")),
        user=os.getenv("DB_USER"),
        password=os.getenv("DB_PASSWORD"),
        database=os.getenv("DB_NAME"),
        ssl_ca=os.getenv("DB_SSL_CA"),
        ssl_verify_cert=True,
        ssl_verify_identity=True,
        connect_timeout=15
    )

    print("SUCCESS: Connected to TiDB Cloud!")

    with connection.cursor() as cursor:
        cursor.execute("SELECT DATABASE(), VERSION()")
        result = cursor.fetchone()
        print("Database:", result[0])
        print("TiDB Version:", result[1])

    connection.close()
    print("Connection closed successfully.")

except Exception as error:
    print("CONNECTION FAILED")
    print(type(error).__name__, ":", error)
