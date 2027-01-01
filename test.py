import unittest

from fastapi import HTTPException
from pydantic import ValidationError
from agents.base import Agent, CityContext
from agents.contracts import CitySnapshot, ScenarioConfig
from agents.electricity import ElectricityAgent
from agents.emergency import EmergencyAgent
from agents.map_data import PICKUP_MINUTES, get_city_map
from agents.traffic import TrafficAgent
from agents.waste import WasteAgent
import server
from simulation import run_agent_simulation


class AgentSimulationTests(unittest.TestCase):
    def test_agents_share_a_common_base_class(self):
        for agent_type in (
            EmergencyAgent,
            ElectricityAgent,
            TrafficAgent,
            WasteAgent,
        ):
            with self.subTest(agent=agent_type.__name__):
                self.assertTrue(issubclass(agent_type, Agent))

    def test_larger_map_has_nine_junctions_twelve_roads_and_emergency_locations(self):
        city_map = get_city_map()

        self.assertEqual(len(city_map["junctions"]), 9)
        self.assertEqual(len(city_map["roads"]), 12)
        self.assertEqual(len(city_map["hospitals"]), 2)
        self.assertEqual(len(city_map["emergency_locations"]), 3)
        self.assertEqual(city_map["default_emergency_district"], "central")
        self.assertEqual(city_map["pickup_minutes"], PICKUP_MINUTES)

    def test_two_stage_mission_total_equals_breakdown_everywhere(self):
        for location in ("north", "central", "south"):
            for crisis in ("normal", "closure", "blackout", "both"):
                for coordinated in (True, False):
                    with self.subTest(loc=location, crisis=crisis, coord=coordinated):
                        result = run_agent_simulation(crisis, coordinated, location)
                        self.assertEqual(
                            result["arrival_minutes"],
                            result["response_minutes"]
                            + result["pickup_minutes"]
                            + result["transport_minutes"],
                        )
                        self.assertEqual(result["pickup_minutes"], PICKUP_MINUTES)
                        self.assertEqual(
                            result["mission"]["stage1"]["nodes"][-1],
                            result["emergency"]["junction"],
                        )
                        self.assertEqual(
                            result["mission"]["stage2"]["nodes"][0],
                            result["emergency"]["junction"],
                        )
                        self.assertEqual(
                            result["mission"]["stage2"]["nodes"][-1],
                            result["destination"]["junction"],
                        )

    def test_north_patient_blackout_coordinated_powers_north_hospital(self):
        result = run_agent_simulation("blackout", coordinated=True, emergency_location="north")
        self.assertEqual(result["backup_target"], "North Hospital")
        self.assertEqual(result["destination"]["hospital"], "North Hospital")
        self.assertEqual(result["arrival_minutes"], 12)

    def test_central_patient_blackout_coordinated_chooses_signals_and_south_hospital(self):
        result = run_agent_simulation("blackout", coordinated=True, emergency_location="central")
        self.assertEqual(result["backup_target"], "traffic signals")
        self.assertEqual(result["destination"]["hospital"], "South Hospital")
        self.assertEqual(result["arrival_minutes"], 16)

    def test_south_patient_selects_south_hospital_and_clears_or_hits_waste_once(self):
        coord = run_agent_simulation("normal", coordinated=True, emergency_location="south")
        indep = run_agent_simulation("normal", coordinated=False, emergency_location="south")
        self.assertEqual(coord["destination"]["hospital"], "South Hospital")
        self.assertEqual(indep["destination"]["hospital"], "South Hospital")
        self.assertEqual(coord["waste_delay_minutes"], 0)
        self.assertEqual(indep["waste_delay_minutes"], 3)
        self.assertEqual(indep["waste_delay_stage"], "stage1")
        self.assertEqual(indep["arrival_minutes"] - coord["arrival_minutes"], 3)

    def test_closed_road_is_excluded_from_both_stages(self):
        result = run_agent_simulation("closure", coordinated=True, emergency_location="central")
        self.assertIn("R1", result["closed_roads"])
        self.assertNotIn("R1", result["mission"]["stage1"]["roads"])
        self.assertNotIn("R1", result["mission"]["stage2"]["roads"])
        self.assertNotIn("R1", result["route"]["roads"])

    def test_deterministic_tie_breaking_favors_north_hospital(self):
        # Central B2 in normal mode is 7m to North Hospital and 7m to South Hospital
        result = run_agent_simulation("normal", coordinated=True, emergency_location="central")
        self.assertEqual(result["transport_minutes"], 7)
        self.assertEqual(result["destination"]["hospital"], "North Hospital")

    def test_unreachable_hospital_returns_none(self):
        emergency = EmergencyAgent()
        traffic = TrafficAgent()
        # Isolate B2 completely by closing all 4 incident roads
        isolated = CityContext(
            crisis_name="closure",
            blackout=False,
            closed_roads=frozenset({"R3", "R4", "R8", "R11"}),
            emergency_junction="B2",
        )
        self.assertIsNone(emergency.choose_hospital(isolated, "none", traffic))
        self.assertIsNone(traffic.find_route("B2", isolated, "none", start="A1"))

    def test_completed_emergency_agent_message_never_says_preparing(self):
        for crisis in ("normal", "closure", "blackout", "both"):
            result = run_agent_simulation(crisis, coordinated=True, emergency_location="central")
            emerg = next(a for a in result["agents"] if a["id"] == "emergency")
            self.assertNotIn("Preparing", emerg["message"])


class LegacyApiHardeningTests(unittest.TestCase):
    def setUp(self):
        self._closed = list(server.closed_roads)
        self._traffic = dict(server.traffic)
        self._electricity = dict(server.electricity)
        self._decisions = list(server.decision_log)
        server.reset_city()

    def tearDown(self):
        server.closed_roads[:] = self._closed
        server.traffic.clear()
        server.traffic.update(self._traffic)
        server.electricity.clear()
        server.electricity.update(self._electricity)
        server.decision_log[:] = self._decisions

    def test_city_endpoint_exposes_extended_fields(self):
        data = server.get_city()
        for key in (
            "junctions",
            "roads",
            "closed_roads",
            "hospitals",
            "fire_stations",
            "electricity",
            "traffic",
        ):
            self.assertIn(key, data)

    def test_invalid_road_and_junction_return_404(self):
        for fn in (server.close_road, server.open_road):
            with self.assertRaises(HTTPException) as ctx:
                fn("R999")
            self.assertEqual(ctx.exception.status_code, 404)

        with self.assertRaises(HTTPException) as ctx:
            server.set_traffic("R999", 10)
        self.assertEqual(ctx.exception.status_code, 404)

        with self.assertRaises(HTTPException) as ctx:
            server.set_power("Z9", 50)
        self.assertEqual(ctx.exception.status_code, 404)

    def test_negative_traffic_and_out_of_range_power_return_422(self):
        with self.assertRaises(HTTPException) as ctx:
            server.set_traffic("R1", -5)
        self.assertEqual(ctx.exception.status_code, 422)

        for bad_level in (-1, 101):
            with self.assertRaises(HTTPException) as ctx:
                server.set_power("A1", bad_level)
            self.assertEqual(ctx.exception.status_code, 422)

    def test_decision_rejects_duplicate_junctions_and_accepts_valid_route(self):
        bad = server.Decision(agent="traffic", route=["A1", "A2", "A1", "B2"], reason="loop")
        self.assertEqual(server.check_decision(bad)["status"], "rejected")

        good = server.Decision(agent="traffic", route=["A1", "A2", "B2"], reason="clear")
        self.assertEqual(server.check_decision(good)["status"], "accepted")
        self.assertEqual(len(server.decision_log), 1)
        self.assertEqual(server.decision_log[0]["agent"], "traffic")

    def test_reset_clears_decision_log_and_is_idempotent(self):
        server.close_road("R1")
        server.set_traffic("R1", 55)
        server.set_power("A1", 20)
        server.check_decision(server.Decision(agent="emergency", route=["A1", "A2", "B2"]))

        server.reset_city()
        self.assertEqual(server.closed_roads, [])
        self.assertEqual(server.decision_log, [])
        self.assertEqual(server.traffic, server.start_traffic)
        self.assertEqual(server.electricity, server.start_electricity)

        # Repeated reset remains safe and leaves 9-junction simulation unaffected
        server.reset_city()
        sim = run_agent_simulation("both", coordinated=True, emergency_location="north")
        self.assertEqual(sim["destination"]["hospital"], "North Hospital")
        self.assertEqual(sim["arrival_minutes"], 24)


class SimulationContractTests(unittest.TestCase):
    def test_scenario_config_rejects_unsupported_fields_and_values(self):
        with self.assertRaises(ValidationError):
            ScenarioConfig(crisis="flooding")  # type: ignore[arg-type]
        with self.assertRaises(ValidationError):
            ScenarioConfig(crisis="normal", hospital_capacity=10)  # type: ignore[call-arg]

    def test_snapshot_validates_for_all_24_combinations(self):
        for loc in ("north", "central", "south"):
            for crisis in ("normal", "closure", "blackout", "both"):
                for coordinated in (True, False):
                    with self.subTest(loc=loc, crisis=crisis, coord=coordinated):
                        raw = run_agent_simulation(crisis, coordinated, loc)
                        self.assertEqual(raw["schema_version"], "2.0")
                        self.assertEqual(raw["source_model"], "9-junction-agent-simulator")
                        snap = CitySnapshot.model_validate(raw["snapshot"])

                        # Valid graph endpoints & facility references
                        j_ids = {j.id for j in snap.graph.junctions}
                        r_ids = {r.id for r in snap.graph.roads}
                        f_ids = {f.id for f in snap.graph.facilities}
                        self.assertEqual(len(j_ids), 9)
                        self.assertEqual(len(r_ids), 12)
                        for road in snap.graph.roads:
                            self.assertIn(road.start, j_ids)
                            self.assertIn(road.end, j_ids)
                        for fac in snap.graph.facilities:
                            self.assertIn(fac.junction, j_ids)

                        # Mission invariants match top-level legacy fields
                        self.assertEqual(len(snap.missions), 1)
                        mission = snap.missions[0]
                        self.assertEqual(mission.outcome, "planned")
                        self.assertEqual(mission.total_minutes, raw["arrival_minutes"])
                        self.assertEqual(
                            mission.total_minutes,
                            mission.response_minutes
                            + mission.pickup_minutes
                            + mission.transport_minutes,
                        )
                        self.assertIn(mission.destination_hospital_id, f_ids)
                        self.assertEqual(mission.destination_junction, raw["destination"]["junction"])

                        # Structured decisions are sequential, valid, and consistent
                        sequences = [d.sequence for d in snap.decisions]
                        self.assertEqual(sequences, list(range(1, len(snap.decisions) + 1)))
                        self.assertTrue(any(d.decision_type == "hospital_selection" for d in snap.decisions))
                        self.assertTrue(any(d.decision_type == "route_calculation" for d in snap.decisions))
                        self.assertTrue(any(d.decision_type == "waste_corridor" for d in snap.decisions))
                        for d in snap.decisions:
                            for rid in d.affected_roads:
                                self.assertIn(rid, r_ids)
                            for fid in d.affected_facilities:
                                self.assertIn(fid, f_ids)

    def test_decision_alternatives_match_actual_outcomes(self):
        res = run_agent_simulation("blackout", coordinated=True, emergency_location="north")
        snap = CitySnapshot.model_validate(res["snapshot"])
        alloc = next(d for d in snap.decisions if d.decision_type == "backup_allocation")
        self.assertEqual(alloc.source_agent, "coordinator")
        self.assertEqual(alloc.target_agent, "electricity")
        selected = [alt for alt in alloc.alternatives if alt.selected]
        self.assertEqual(len(selected), 1)
        self.assertEqual(selected[0].option, res["backup_target"])
        self.assertEqual(selected[0].total_minutes, res["arrival_minutes"])

    def test_modern_and_legacy_models_remain_explicitly_separated(self):
        agent_map = server.get_agent_map()
        legacy_city = server.get_city()
        self.assertEqual(agent_map["source_model"], "9-junction-agent-simulator")
        self.assertEqual(len(agent_map["junctions"]), 9)
        self.assertEqual(len(legacy_city["junctions"]), 4)
        self.assertNotIn("source_model", legacy_city)


if __name__ == "__main__":
    unittest.main()
