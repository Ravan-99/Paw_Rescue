"""Locust load test for PawRescue Flask REST API endpoints.

Usage:
    PAWRESCUE_TEST_TOKEN="<supabase-jwt>" locust -f tests/locustfile.py --host http://localhost:5000
"""

import os
import random

from locust import HttpUser, between, task

_CONDITIONS = ("injured", "sick", "abandoned", "needs_assistance")
_DHAKA_LAT = 23.8103
_DHAKA_LNG = 90.4125


class PawRescueUser(HttpUser):
    """Simulated PawRescue citizen and verified volunteer traffic."""

    wait_time = between(1.0, 3.0)

    def on_start(self) -> None:
        self.token = os.getenv("PAWRESCUE_TEST_TOKEN", "").strip()

    def _auth_headers(self) -> dict[str, str]:
        if not self.token:
            return {}
        return {"Authorization": f"Bearer {self.token}"}

    @task(2)
    def check_health(self) -> None:
        self.client.get("/api/health", name="GET /api/health")

    @task(5)
    def list_public_reports(self) -> None:
        self.client.get("/api/reports?page=1&per_page=20", name="GET /api/reports")

    @task(2)
    def reverse_geocode(self) -> None:
        lat = round(_DHAKA_LAT + random.uniform(-0.02, 0.02), 4)
        lng = round(_DHAKA_LNG + random.uniform(-0.02, 0.02), 4)
        self.client.get(
            f"/api/geocode/reverse?lat={lat}&lng={lng}",
            name="GET /api/geocode/reverse",
        )

    @task(3)
    def list_nearby_reports(self) -> None:
        if not self.token:
            return
        self.client.get(
            f"/api/reports/nearby?lat={_DHAKA_LAT}&lng={_DHAKA_LNG}&radius_km=10",
            headers=self._auth_headers(),
            name="GET /api/reports/nearby",
        )

    @task(1)
    def create_report(self) -> None:
        if not self.token:
            return
        lat = round(_DHAKA_LAT + random.uniform(-0.03, 0.03), 6)
        lng = round(_DHAKA_LNG + random.uniform(-0.03, 0.03), 6)
        payload = {
            "condition": random.choice(_CONDITIONS),
            "description": "Locust load-test animal rescue report",
            "location": {"lat": lat, "lng": lng},
            "address_label": "Dhaka Load Test Sector",
            "run_ai_triage": False,
        }
        self.client.post(
            "/api/reports",
            json=payload,
            headers=self._auth_headers(),
            name="POST /api/reports",
        )
