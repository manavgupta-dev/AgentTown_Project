"""
Intelligent Hospital Agent & Dynamic Bed Resource Management (AgentTown 2.0).

Manages two strictly INDEPENDENT bed pools per hospital:
  - "general": general / emergency admission beds (stable & urgent patients)
  - "icu":     intensive-care beds (critical patients)

ICU beds are NEVER counted as general beds.
Invariant enforced on every reservation/admission/release:
  occupied >= 0, reserved >= 0, occupied + reserved <= total
  available = total - occupied - reserved >= 0

IMPORTANT: Simplified deterministic simulation rules — NOT real clinical triage guidance.
Every simulation creates fresh mutable HospitalResourceState objects; shared city
profile definitions are never mutated.
"""

from dataclasses import dataclass, field
from typing import Literal

from agents.base import Agent, AgentReport, CityContext

PatientSeverity = Literal["stable", "urgent", "critical"]
RequiredBedPool = Literal["general", "icu"]
ReservationStatus = Literal["requested", "reserved", "admitted", "released", "rejected"]
HospitalOperationalBadge = Literal["available", "limited", "full", "offline"]

DEFAULT_PATIENT_SEVERITY: PatientSeverity = "urgent"

SEVERITY_REQUIREMENTS: dict[PatientSeverity, dict[str, str]] = {
    "stable": {
        "pool": "general",
        "label": "Stable",
        "requirement": "General / emergency treatment bed",
    },
    "urgent": {
        "pool": "general",
        "label": "Urgent",
        "requirement": "Emergency admission bed (general pool)",
    },
    "critical": {
        "pool": "icu",
        "label": "Critical",
        "requirement": "ICU critical-care bed",
    },
}

# Illustrative deterministic capacities indexed by hospital junction
DEFAULT_HOSPITAL_CAPACITIES: dict[str, dict[str, int | bool]] = {
    # Classic City (9J)
    "A3": {
        "general_total": 20,
        "general_occupied": 12,
        "icu_total": 6,
        "icu_occupied": 5,
        "backup_capable": True,
        "power_dependent": True,
    },
    "C3": {
        "general_total": 18,
        "general_occupied": 12,
        "icu_total": 6,
        "icu_occupied": 3,
        "backup_capable": False,
        "power_dependent": True,
    },
    # Expanded City (25J)
    "A5": {
        "general_total": 24,
        "general_occupied": 18,
        "icu_total": 8,
        "icu_occupied": 5,
        "backup_capable": True,
        "power_dependent": True,
    },
    "C4": {
        "general_total": 28,
        "general_occupied": 22,
        "icu_total": 8,
        "icu_occupied": 7,
        "backup_capable": False,
        "power_dependent": True,
    },
    "E2": {
        "general_total": 16,
        "general_occupied": 10,
        "icu_total": 4,
        "icu_occupied": 2,
        "backup_capable": False,
        "power_dependent": True,
    },
}


def resolve_required_pool(severity: str = DEFAULT_PATIENT_SEVERITY) -> RequiredBedPool:
    if severity not in SEVERITY_REQUIREMENTS:
        raise ValueError(
            f"Unknown patient severity '{severity}'. Supported: {', '.join(SEVERITY_REQUIREMENTS)}."
        )
    return SEVERITY_REQUIREMENTS[severity]["pool"]  # type: ignore[return-value]


@dataclass
class BedPoolState:
    total: int
    occupied: int
    reserved: int = 0

    def __post_init__(self) -> None:
        if self.total < 0 or self.occupied < 0 or self.reserved < 0:
            raise ValueError("Bed counts cannot be negative.")
        if self.occupied + self.reserved > self.total:
            raise ValueError("Occupied + reserved beds cannot exceed total capacity.")

    @property
    def available(self) -> int:
        return self.total - self.occupied - self.reserved

    @property
    def utilization_ratio(self) -> float:
        if self.total <= 0:
            return 1.0
        return (self.occupied + self.reserved) / self.total

    def copy(self) -> "BedPoolState":
        return BedPoolState(
            total=self.total,
            occupied=self.occupied,
            reserved=self.reserved,
        )

    def to_dict(self) -> dict:
        return {
            "total": self.total,
            "occupied": self.occupied,
            "reserved": self.reserved,
            "available": self.available,
            "utilization_pct": round(self.utilization_ratio * 100, 1),
        }


@dataclass
class HospitalResourceState:
    id: str
    name: str
    junction: str
    district: str | None
    general: BedPoolState
    icu: BedPoolState
    powered: bool = True
    backup_assigned: bool = False
    backup_capable: bool = False
    power_dependent: bool = True
    admission_suspended: bool = False
    active_reservations: list[str] = field(default_factory=list)
    completed_admissions: list[str] = field(default_factory=list)

    def pool(self, kind: RequiredBedPool) -> BedPoolState:
        return self.general if kind == "general" else self.icu

    @property
    def status_badge(self) -> HospitalOperationalBadge:
        if not self.powered or self.admission_suspended:
            return "offline" if not self.powered else "full"
        if self.general.available == 0 and self.icu.available == 0:
            return "full"
        if self.general.available <= 2 or self.icu.available <= 1:
            return "limited"
        return "available"

    def to_dict(self) -> dict:
        return {
            "id": self.id,
            "name": self.name,
            "junction": self.junction,
            "district": self.district,
            "powered": self.powered,
            "backup_assigned": self.backup_assigned,
            "backup_capable": self.backup_capable,
            "power_dependent": self.power_dependent,
            "admission_suspended": self.admission_suspended,
            "status_badge": self.status_badge,
            "general": self.general.to_dict(),
            "icu": self.icu.to_dict(),
            "total_available": self.general.available + self.icu.available,
            "total_reserved": self.general.reserved + self.icu.reserved,
            "active_reservations": list(self.active_reservations),
            "completed_admissions": list(self.completed_admissions),
        }


@dataclass
class Reservation:
    mission_id: str
    hospital_id: str
    hospital_name: str
    hospital_junction: str
    required_resource: RequiredBedPool
    status: ReservationStatus
    reason: str = ""

    def to_dict(self) -> dict:
        return {
            "mission_id": self.mission_id,
            "hospital_id": self.hospital_id,
            "hospital_name": self.hospital_name,
            "hospital_junction": self.hospital_junction,
            "required_resource": self.required_resource,
            "status": self.status,
            "reason": self.reason,
        }


class HospitalAgent(Agent):
    id = "hospital"

    def propose(self, context: CityContext) -> AgentReport:
        required_pool = resolve_required_pool(context.patient_severity)
        states = self.init_states(context, backup_target="none")
        accepting = [
            s.name
            for s in states.values()
            if not s.admission_suspended and s.pool(required_pool).available > 0
        ]
        if not accepting:
            return AgentReport(
                self.id,
                "DONE",
                f"No hospitals currently have available {required_pool.upper()} beds.",
                "Alert: admission capacity exhausted.",
            )
        return AgentReport(
            self.id,
            "DONE",
            f"Monitoring {len(states)} hospital(s); {len(accepting)} have open {required_pool.upper()} capacity.",
        )

    def init_states(
        self,
        context: CityContext,
        backup_target: str = "none",
    ) -> dict[str, HospitalResourceState]:
        """Build fresh mutable per-simulation hospital resource states (never mutates profiles)."""
        states: dict[str, HospitalResourceState] = {}
        for hosp in context.profile.hospitals:
            hj = hosp["junction"]
            hid = hosp.get("id", f"hospital-{hj.lower()}")
            defaults = DEFAULT_HOSPITAL_CAPACITIES.get(
                hj,
                {
                    "general_total": 16,
                    "general_occupied": 10,
                    "icu_total": 4,
                    "icu_occupied": 2,
                    "backup_capable": False,
                    "power_dependent": True,
                },
            )
            gen_total = int(hosp.get("general_total", defaults["general_total"]))
            gen_occ = int(hosp.get("general_occupied", defaults["general_occupied"]))
            icu_total = int(hosp.get("icu_total", defaults["icu_total"]))
            icu_occ = int(hosp.get("icu_occupied", defaults["icu_occupied"]))
            backup_capable = bool(hosp.get("backup_capable", defaults["backup_capable"]))
            power_dependent = bool(hosp.get("power_dependent", defaults["power_dependent"]))

            # Overcapacity crisis exhausts both bed pools and suspends new admissions
            overcapacity = hj in context.unavailable_hospitals
            if overcapacity:
                gen_occ = gen_total
                icu_occ = icu_total

            # Override hooks for deterministic unit tests (e.g. ICU exhaustion)
            if hj in context.exhausted_icu_hospitals:
                icu_occ = icu_total
            if hj in context.exhausted_general_hospitals:
                gen_occ = gen_total

            powered = True
            backup_assigned = False
            if hj in context.profile.blackout_affected_hospitals and context.blackout:
                backup_assigned = backup_target == hosp["name"]
                powered = backup_assigned

            states[hj] = HospitalResourceState(
                id=hid,
                name=hosp["name"],
                junction=hj,
                district=hosp.get("district"),
                general=BedPoolState(total=gen_total, occupied=gen_occ),
                icu=BedPoolState(total=icu_total, occupied=icu_occ),
                powered=powered,
                backup_assigned=backup_assigned,
                backup_capable=backup_capable,
                power_dependent=power_dependent,
                admission_suspended=overcapacity,
            )
        return states

    def evaluate_eligibility(
        self,
        state: HospitalResourceState,
        required_pool: RequiredBedPool,
    ) -> tuple[bool, str | None, str | None]:
        """Separate eligibility check returning machine-readable reason code + text."""
        if state.admission_suspended:
            return (
                False,
                "admission_suspended",
                f"Unavailable: {state.name} admission diverted (overcapacity).",
            )
        if state.power_dependent and not state.powered:
            return (
                False,
                "insufficient_power",
                f"Unavailable: {state.name} lacks grid or backup power.",
            )
        pool = state.pool(required_pool)
        if pool.available <= 0:
            code = "no_icu_beds" if required_pool == "icu" else "no_general_beds"
            return (
                False,
                code,
                f"Unavailable: no {required_pool.upper()} beds available at {state.name}.",
            )
        return True, None, None

    def reserve(
        self,
        state: HospitalResourceState,
        mission_id: str,
        required_pool: RequiredBedPool,
        existing_reservations: dict[str, Reservation],
    ) -> Reservation:
        """Reserve 1 bed from the required pool with duplicate & overflow protection."""
        if mission_id in existing_reservations:
            existing = existing_reservations[mission_id]
            if existing.status in ("reserved", "admitted"):
                return existing

        eligible, code, reason = self.evaluate_eligibility(state, required_pool)
        if not eligible:
            res = Reservation(
                mission_id=mission_id,
                hospital_id=state.id,
                hospital_name=state.name,
                hospital_junction=state.junction,
                required_resource=required_pool,
                status="rejected",
                reason=reason or code or "ineligible",
            )
            existing_reservations[mission_id] = res
            return res

        pool = state.pool(required_pool)
        if pool.occupied + pool.reserved + 1 > pool.total:
            res = Reservation(
                mission_id=mission_id,
                hospital_id=state.id,
                hospital_name=state.name,
                hospital_junction=state.junction,
                required_resource=required_pool,
                status="rejected",
                reason=f"Capacity overflow prevented on {required_pool.upper()} pool.",
            )
            existing_reservations[mission_id] = res
            return res

        pool.reserved += 1
        state.active_reservations.append(mission_id)
        res = Reservation(
            mission_id=mission_id,
            hospital_id=state.id,
            hospital_name=state.name,
            hospital_junction=state.junction,
            required_resource=required_pool,
            status="reserved",
            reason=f"Reserved 1 {required_pool.upper()} bed ({pool.available} remaining).",
        )
        existing_reservations[mission_id] = res
        return res

    def admit(
        self,
        state: HospitalResourceState,
        reservation: Reservation,
    ) -> Reservation:
        """Idempotently convert a reserved bed into an occupied admission."""
        if reservation.status == "admitted":
            return reservation
        if reservation.status != "reserved":
            raise ValueError(
                f"Cannot admit reservation '{reservation.mission_id}' from status '{reservation.status}'."
            )
        pool = state.pool(reservation.required_resource)
        if pool.reserved <= 0:
            raise ValueError("No reserved bed available to convert to occupied.")
        pool.reserved -= 1
        pool.occupied += 1
        if reservation.mission_id in state.active_reservations:
            state.active_reservations.remove(reservation.mission_id)
        state.completed_admissions.append(reservation.mission_id)
        reservation.status = "admitted"
        reservation.reason = (
            f"Patient admitted to 1 {reservation.required_resource.upper()} bed "
            f"({pool.occupied}/{pool.total} occupied)."
        )
        return reservation

    def release(
        self,
        state: HospitalResourceState,
        reservation: Reservation,
        reason: str = "Mission failed or cancelled prior to admission.",
    ) -> Reservation:
        """Release a reserved bed cleanly back to available capacity."""
        if reservation.status != "reserved":
            return reservation
        pool = state.pool(reservation.required_resource)
        if pool.reserved > 0:
            pool.reserved -= 1
        if reservation.mission_id in state.active_reservations:
            state.active_reservations.remove(reservation.mission_id)
        reservation.status = "released"
        reservation.reason = reason
        return reservation
