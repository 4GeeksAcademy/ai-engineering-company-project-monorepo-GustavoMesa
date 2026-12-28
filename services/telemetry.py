import json
import logging
import re
from datetime import datetime
from pathlib import Path
from typing import Any, Self
from uuid import UUID

from fastapi import APIRouter
from pydantic import BaseModel, ConfigDict, ValidationInfo, field_validator, model_validator

with (
    Path(__file__).resolve().parents[1]
    / "docs"
    / "telemetry"
    / "event-schemas.json"
).open(encoding="utf-8") as schema_file:
    schema = json.load(schema_file)

EVENT_TYPES = frozenset(
    branch["properties"]["event_type"]["const"] for branch in schema["oneOf"]
)
PRODUCERS = frozenset(schema["properties"]["producer"]["enum"])
SCHEMA_VERSION = schema["properties"]["schemaVersion"]["const"]
MOVEMENT_EVENTS = frozenset(
    {"inbound_order_created", "outbound_order_created", "stock_waste_registered"}
)
FORM_EVENTS = frozenset(
    {"navigation_movement_form_opened", "navigation_movement_form_abandoned"}
)
UTC_TIMESTAMP = re.compile(
    r"^[0-9]{4}-[0-9]{2}-[0-9]{2}[Tt][0-9]{2}:[0-9]{2}:[0-9]{2}"
    r"(?:\.[0-9]+)?(?:Z|\+00:00)$"
)
UUID_STRING = re.compile(
    r"^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-"
    r"[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$"
)

logger = logging.getLogger("brasaland.telemetry")
router = APIRouter(prefix="/telemetry", tags=["telemetry"])


class TelemetryEvent(BaseModel):
    model_config = ConfigDict(extra="forbid")

    eventId: UUID
    timestamp: datetime
    sessionId: UUID | None
    userId: UUID | None
    event_type: str
    producer: str
    schemaVersion: str
    requestId: UUID
    interactionId: UUID | None = None
    properties: dict[str, Any]

    @field_validator("timestamp", mode="before")
    @classmethod
    def timestamp_is_utc(cls, value: Any) -> Any:
        if not isinstance(value, str) or not UTC_TIMESTAMP.fullmatch(value):
            raise ValueError("timestamp must be an RFC 3339 UTC string")
        return value

    @field_validator("event_type")
    @classmethod
    def event_type_is_approved(cls, value: str) -> str:
        if value not in EVENT_TYPES:
            raise ValueError("event_type is not in the telemetry contract")
        return value

    @field_validator("producer")
    @classmethod
    def producer_is_approved(cls, value: str) -> str:
        if value not in PRODUCERS:
            raise ValueError("producer is not in the telemetry contract")
        return value

    @field_validator("schemaVersion")
    @classmethod
    def schema_version_is_current(cls, value: str) -> str:
        if value != SCHEMA_VERSION:
            raise ValueError("schemaVersion is not the current contract version")
        return value

    @field_validator(
        "eventId", "sessionId", "userId", "requestId", "interactionId", mode="before"
    )
    @classmethod
    def id_is_canonical(cls, value: Any, info: ValidationInfo) -> Any:
        if value is None and info.field_name in {"sessionId", "userId"}:
            return value
        if not isinstance(value, str) or not UUID_STRING.fullmatch(value):
            raise ValueError("ID must be a hyphenated UUID string")
        return value

    @model_validator(mode="after")
    def required_context_is_present(self) -> Self:
        if self.event_type in MOVEMENT_EVENTS and self.userId is None:
            raise ValueError("userId is required for inventory movements")
        if self.event_type in FORM_EVENTS and self.interactionId is None:
            raise ValueError("interactionId is required for form events")
        return self


class TelemetryBatch(BaseModel):
    model_config = ConfigDict(extra="forbid")

    events: list[TelemetryEvent]


@router.post("/events")
def receive_events(batch: TelemetryBatch) -> dict[str, int]:
    logger.info(
        "Telemetry batch received: count=%d, event_types=%s",
        len(batch.events),
        [event.event_type for event in batch.events],
    )
    return {"received": len(batch.events)}
