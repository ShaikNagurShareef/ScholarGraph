import os

if os.environ.get("TEST_DATABASE_URL"):
    os.environ["DATABASE_URL"] = os.environ["TEST_DATABASE_URL"]
os.environ.setdefault("RUN_WORKER", "false")
os.environ.setdefault("ADMIN_EMAILS", "root-admin@test.io")
