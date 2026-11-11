from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


def test_root_returns_app_info():
    r = client.get("/")
    assert r.status_code == 200
    body = r.json()
    assert body["name"] == "GridWise API"
    assert body["health"] == "/api/health"


def test_health_ok():
    r = client.get("/api/health")
    assert r.status_code == 200
    body = r.json()
    assert body["status"] == "ok"
    assert body["service"] == "GridWise API"
    assert "version" in body and "timestamp" in body


def test_cors_allows_vite_origin():
    r = client.get("/api/health", headers={"Origin": "http://localhost:5173"})
    assert r.headers["access-control-allow-origin"] == "http://localhost:5173"


def test_cors_blocks_other_origin():
    r = client.get("/api/health", headers={"Origin": "http://evil.example"})
    assert "access-control-allow-origin" not in r.headers
