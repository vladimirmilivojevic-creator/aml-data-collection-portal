from app.config import normalize_database_url
from tests.conftest import login


def test_login_and_me(client):
    headers = login(client, "mlro@dcb.demo")
    me = client.get("/api/auth/me", headers=headers).json()
    assert me["role"] == "form_filler"
    assert me["institution"]["name"] == "Danube Commercial Bank"


def test_email_is_case_insensitive(client):
    assert login(client, "  Supervisor@Authority.demo ")


def test_wrong_password_and_unknown_email_get_the_same_answer(client):
    wrong_password = client.post("/api/auth/login", data={"username": "mlro@dcb.demo", "password": "nope"})
    unknown_email = client.post("/api/auth/login", data={"username": "who@nowhere.demo", "password": "nope"})
    assert wrong_password.status_code == unknown_email.status_code == 401
    assert wrong_password.json() == unknown_email.json()


def test_requests_without_a_valid_token_are_rejected(client):
    assert client.get("/api/auth/me").status_code == 401
    assert client.get("/api/auth/me", headers={"Authorization": "Bearer not-a-jwt"}).status_code == 401


def test_deactivated_user_cannot_use_an_old_token(client, run_db):
    headers = login(client, "mlro@dcb.demo")

    async def deactivate(db):
        from sqlalchemy import update

        from app.models import User

        await db.execute(update(User).where(User.email == "mlro@dcb.demo").values(is_active=False))
        await db.commit()

    run_db(deactivate)
    assert client.get("/api/auth/me", headers=headers).status_code == 401


def test_roles_are_enforced(client, supervisor, danube):
    assert client.get("/api/analytics/periods/1", headers=danube).status_code == 403
    assert client.get("/api/my/returns", headers=supervisor).status_code == 403


def test_security_headers(client):
    response = client.get("/api/health")
    assert response.json() == {"status": "ok"}
    assert response.headers["X-Content-Type-Options"] == "nosniff"
    assert response.headers["X-Frame-Options"] == "DENY"
    assert response.headers["Cache-Control"] == "no-store"


def test_database_url_normalization():
    neon = "postgresql://user:secret@ep-x.eu-central-1.aws.neon.tech/neondb?sslmode=require&channel_binding=require"
    assert (
        normalize_database_url(neon)
        == "postgresql+asyncpg://user:secret@ep-x.eu-central-1.aws.neon.tech/neondb?ssl=require"
    )
    assert normalize_database_url("postgres://u:p@h/db") == "postgresql+asyncpg://u:p@h/db"
    assert normalize_database_url("sqlite+aiosqlite:///./x.db") == "sqlite+aiosqlite:///./x.db"
