from collections.abc import Iterator

import pytest
from fakeredis import FakeAsyncRedis, FakeServer
from fastapi.testclient import TestClient
from pydantic import ValidationError

from app.config import Settings
from app.controllers.dependencies import get_redis
from app.main import create_app

SITE = "https://formsaathi.example"


@pytest.fixture
def server() -> FakeServer:
    return FakeServer()


@pytest.fixture
def client(server: FakeServer) -> Iterator[TestClient]:
    app = create_app(Settings(_env_file=None, allowed_origins=[SITE]))
    app.dependency_overrides[get_redis] = lambda: FakeAsyncRedis(server=server)
    with TestClient(app) as test_client:
        yield test_client


def test_health_ok(client: TestClient) -> None:
    response = client.get("/api/v1/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok", "redis": "ok"}


def test_health_reports_redis_outage(client: TestClient, server: FakeServer) -> None:
    server.connected = False
    response = client.get("/api/v1/health")
    assert response.status_code == 503
    assert response.json() == {"status": "unavailable", "redis": "unavailable"}


def test_health_with_no_redis_running() -> None:
    settings = Settings(_env_file=None, redis_url="redis://127.0.0.1:1/0")
    with TestClient(create_app(settings)) as real_client:
        assert real_client.get("/api/v1/health").status_code == 503


@pytest.mark.parametrize(("origin", "allowed"), [(SITE, SITE), ("https://evil.example", None)])
def test_cors_allows_only_listed_origins(
    client: TestClient, origin: str, allowed: str | None
) -> None:
    response = client.get("/api/v1/health", headers={"Origin": origin})
    assert response.headers.get("access-control-allow-origin") == allowed


def test_origins_are_read_from_a_comma_separated_variable(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("ALLOWED_ORIGINS", "https://a.example/, https://b.example")
    assert Settings(_env_file=None).allowed_origins == ["https://a.example", "https://b.example"]


def test_wildcard_origin_is_rejected(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("ALLOWED_ORIGINS", "*")
    with pytest.raises(ValidationError):
        Settings(_env_file=None)
