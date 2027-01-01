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


class ExpandedCityProfileTests(unittest.TestCase):
    def test_classic_default_compatibility_on_map_and_run(self):
        default_map = server.get_agent_map()
        explicit_map = server.get_agent_map(profile="classic")
        self.assertEqual(default_map["profile"], "classic")
        self.assertEqual(default_map["source_model"], "9-junction-agent-simulator")
        self.assertEqual(len(default_map["junctions"]), len(explicit_map["junctions"]))
        self.assertEqual(len(default_map["roads"]), 12)

        default_res = run_agent_simulation("normal", coordinated=True, emergency_location="central")
        self.assertEqual(default_res["profile"], "classic")
        self.assertEqual(default_res["station"]["junction"], "A1")

    def test_expanded_graph_connectivity_and_invariants(self):
        exp_map = server.get_agent_map(profile="expanded")
        self.assertEqual(exp_map["profile"], "expanded")
        self.assertEqual(exp_map["source_model"], "25-junction-expanded-simulator")
        self.assertEqual(len(exp_map["junctions"]), 25)
        self.assertEqual(len(exp_map["roads"]), 40)
        self.assertEqual(len(exp_map["districts"]), 5)
        self.assertEqual(len(exp_map["hospitals"]), 3)
        self.assertEqual(len(exp_map["ambulance_stations"]), 2)
        self.assertEqual(len(exp_map["fire_stations"]), 2)
        self.assertEqual(len(exp_map["power_substations"]), 2)
        self.assertEqual(len(exp_map["waste_facilities"]), 2)
        self.assertEqual(len(exp_map["signal_junctions"]), 16)
        self.assertEqual(len(exp_map["emergency_locations"]), 5)

        junction_ids = [j["id"] for j in exp_map["junctions"]]
        self.assertEqual(len(junction_ids), len(set(junction_ids)))
        jset = set(junction_ids)

        road_ids = [r["id"] for r in exp_map["roads"]]
        self.assertEqual(len(road_ids), len(set(road_ids)))

        adj: dict[str, list[str]] = {jid: [] for jid in junction_ids}
        for road in exp_map["roads"]:
            self.assertIn(road["start"], jset)
            self.assertIn(road["end"], jset)
            self.assertGreater(road["minutes"], 0)
            adj[road["start"]].append(road["end"])
            adj[road["end"]].append(road["start"])

        # BFS connectivity from A1 must reach all 25 junctions
        seen = {"A1"}
        queue = ["A1"]
        while queue:
            cur = queue.pop(0)
            for nxt in adj[cur]:
                if nxt not in seen:
                    seen.add(nxt)
                    queue.append(nxt)
        self.assertEqual(seen, jset)

        # All 5 districts partition the 25 junctions cleanly
        covered: list[str] = []
        for dist in exp_map["districts"]:
            covered.extend(dist["junctions"])
        self.assertEqual(len(covered), 25)
        self.assertEqual(set(covered), jset)

        # Fire stations are marked infrastructure-only for future agent
        for fs in exp_map["fire_stations"]:
            self.assertEqual(fs["operational_status"], "standby_future_agent")
            self.assertFalse(fs["dispatch_implemented"])

        # All emergency locations and facilities sit on valid junctions
        for loc in exp_map["emergency_locations"]:
            self.assertIn(loc["junction"], jset)
        for hosp in exp_map["hospitals"]:
            self.assertIn(hosp["junction"], jset)
        for st in exp_map["ambulance_stations"]:
            self.assertIn(st["junction"], jset)

    def test_profile_specific_validation_rejects_invalid_inputs(self):
        with self.assertRaises(ValueError):
            get_city_map("unknown")

        with self.assertRaises(HTTPException) as ctx_map:
            server.get_agent_map(profile="unknown")  # type: ignore[arg-type]
        self.assertEqual(ctx_map.exception.status_code, 422)

        with self.assertRaises(HTTPException) as ctx_run:
            server.run_agents(
                server.AgentRunRequest(
                    profile="classic",
                    crisis="normal",
                    coordinated=True,
                    emergency_location="west",
                )
            )
        self.assertEqual(ctx_run.exception.status_code, 422)

    def test_all_40_expanded_combinations_and_station_hospital_coverage(self):
        stations_used: set[str] = set()
        hospitals_used: set[str] = set()
        for crisis in ("normal", "closure", "blackout", "both"):
            for coordinated in (True, False):
                for loc in ("north", "west", "central", "east", "south"):
                    res = run_agent_simulation(
                        crisis, coordinated, emergency_location=loc, profile_id="expanded"
                    )
                    self.assertEqual(res["profile"], "expanded")
                    self.assertEqual(res["source_model"], "25-junction-expanded-simulator")
                    self.assertEqual(
                        res["arrival_minutes"],
                        res["response_minutes"]
                        + res["pickup_minutes"]
                        + res["transport_minutes"],
                    )
                    stations_used.add(res["station"]["junction"])
                    hospitals_used.add(res["destination"]["hospital"])

                    # Closed roads excluded from both stages
                    for closed in res["closed_roads"]:
                        self.assertNotIn(closed, res["mission"]["stage1"]["roads"])
                        self.assertNotIn(closed, res["mission"]["stage2"]["roads"])

                    # Snapshot contract validates and all decision references belong to expanded graph
                    snap = CitySnapshot.model_validate(res["snapshot"])
                    self.assertEqual(snap.profile, "expanded")
                    self.assertEqual(len(snap.graph.junctions), 25)
                    self.assertEqual(len(snap.graph.roads), 40)
                    r_ids = {r.id for r in snap.graph.roads}
                    f_ids = {f.id for f in snap.graph.facilities}
                    for dec in snap.decisions:
                        for rid in dec.affected_roads:
                            self.assertIn(rid, r_ids)
                        for fid in dec.affected_facilities:
                            self.assertIn(fid, f_ids)

        # Deterministic selection uses both EMS stations and all 3 hospitals across scenarios
        self.assertEqual(stations_used, {"A1", "E5"})
        self.assertEqual(
            hospitals_used,
            {"North Medical Center", "Central General Hospital", "South Community Hospital"},
        )

    def test_state_isolation_and_determinism_across_profiles(self):
        c_before = run_agent_simulation("both", True, "central", profile_id="classic")
        e_run_1 = run_agent_simulation("both", True, "east", profile_id="expanded")
        e_run_2 = run_agent_simulation("both", True, "east", profile_id="expanded")
        c_after = run_agent_simulation("both", True, "central", profile_id="classic")

        self.assertEqual(c_before, c_after)
        self.assertEqual(e_run_1, e_run_2)
        self.assertNotEqual(c_before["source_model"], e_run_1["source_model"])

    def test_expanded_station_selection_policy_and_unreachable_hospital(self):
        # West patient (B2) is closest to A1; East patient (C5) is closest to E5
        west_res = run_agent_simulation("normal", True, "west", profile_id="expanded")
        east_res = run_agent_simulation("normal", True, "east", profile_id="expanded")
        self.assertEqual(west_res["station"]["junction"], "A1")
        self.assertEqual(east_res["station"]["junction"], "E5")

        # Verify unreachable hospital returns None on expanded profile when isolated
        from agents.base import CityContext
        from agents.emergency import EmergencyAgent
        from agents.map_data import EXPANDED_PROFILE

        isolated = frozenset(
            r["id"]
            for r in EXPANDED_PROFILE.roads
            if r["start"] in {"A5", "C4", "E2"} or r["end"] in {"A5", "C4", "E2"}
        )
        ctx = CityContext(
            crisis_name="closure",
            blackout=False,
            closed_roads=isolated,
            emergency_junction="C3",
            profile=EXPANDED_PROFILE,
        )
        self.assertIsNone(EmergencyAgent().choose_hospital(ctx, "none"))


class Phase17CrisisEngineTests(unittest.TestCase):
    def test_all_10_crises_registered_and_reference_valid_entities(self):
        from agents.crises import CRISIS_ORDER

        self.assertEqual(len(CRISIS_ORDER), 10)
        for profile_id in ("classic", "expanded"):
            cmap = server.get_agent_map(profile=profile_id)
            crises = cmap["available_crises"]
            self.assertEqual([c["id"] for c in crises], list(CRISIS_ORDER))
            jset = {j["id"] for j in cmap["junctions"]}
            rset = {r["id"] for r in cmap["roads"]}
            hset = {h["junction"] for h in cmap["hospitals"]}

            for c in crises:
                for rid in c["closed_roads"]:
                    self.assertIn(rid, rset)
                for rid in c["flood_closed_roads"]:
                    self.assertIn(rid, rset)
                for rid in c["congestion_delays"]:
                    self.assertIn(rid, rset)
                    self.assertGreater(c["congestion_delays"][rid], 0)
                for rid in c["flood_delays"]:
                    self.assertIn(rid, rset)
                    self.assertGreater(c["flood_delays"][rid], 0)
                for hj in c["unavailable_hospitals"]:
                    self.assertIn(hj, hset)
                if c["fire_junction"]:
                    self.assertIn(c["fire_junction"], jset)

    def test_invalid_crisis_rejected_by_pydantic_and_registry(self):
        with self.assertRaises(ValidationError):
            ScenarioConfig(crisis="meteor_strike")  # type: ignore[arg-type]
        with self.assertRaises(ValueError):
            run_agent_simulation("meteor_strike", True, "central", profile_id="classic")

    def test_traffic_congestion_cost_modifier_and_coordination_mitigation(self):
        off_res = run_agent_simulation("traffic_congestion", False, "central", profile_id="expanded")
        on_res = run_agent_simulation("traffic_congestion", True, "central", profile_id="expanded")
        self.assertEqual(off_res["mission_status"], "succeeded")
        self.assertEqual(on_res["mission_status"], "succeeded")
        self.assertTrue(on_res["traffic_mitigation_active"])
        self.assertFalse(off_res["traffic_mitigation_active"])
        self.assertLessEqual(on_res["arrival_minutes"], off_res["arrival_minutes"])

    def test_urban_flooding_avoids_flood_closed_roads(self):
        for profile_id, loc in (("classic", "south"), ("expanded", "south")):
            res = run_agent_simulation("urban_flooding", True, loc, profile_id=profile_id)
            self.assertEqual(res["mission_status"], "succeeded")
            for closed in res["flood_closed_roads"]:
                self.assertNotIn(closed, res["mission"]["stage1"]["roads"])
                self.assertNotIn(closed, res["mission"]["stage2"]["roads"])

    def test_building_fire_sets_hazard_and_does_not_claim_suppression(self):
        res = run_agent_simulation("building_fire", True, "central", profile_id="expanded")
        self.assertIsNotNone(res["fire_incident"])
        self.assertEqual(res["fire_incident"]["junction"], "B3")
        self.assertTrue(any("no Fire & Rescue Agent" in h for h in res["unresolved_hazards"]))
        for closed in res["closed_roads"]:
            self.assertNotIn(closed, res["route"]["roads"])

    def test_hospital_overcapacity_excludes_full_hospital_with_reason(self):
        c_res = run_agent_simulation("hospital_overcapacity", True, "north", profile_id="classic")
        self.assertNotEqual(c_res["destination"]["junction"], "A3")
        self.assertEqual(c_res["destination"]["junction"], "C3")
        e_res = run_agent_simulation("hospital_overcapacity", True, "central", profile_id="expanded")
        self.assertNotEqual(e_res["destination"]["junction"], "C4")
        snap = CitySnapshot.model_validate(e_res["snapshot"])
        hsel = next(d for d in snap.decisions if d.decision_type == "hospital_selection")
        c4_alt = next(a for a in hsel.alternatives if a.option == "C4")
        self.assertFalse(c4_alt.reachable)
        self.assertIn("overcapacity", c4_alt.reason.lower())

    def test_waste_crisis_clears_when_coordinated_and_delays_when_independent(self):
        on_res = run_agent_simulation("waste_crisis", True, "south", profile_id="classic")
        off_res = run_agent_simulation("waste_crisis", False, "south", profile_id="classic")
        self.assertEqual(on_res["waste_delay_minutes"], 0)
        self.assertGreaterEqual(off_res["waste_delay_minutes"], 4)

    def test_citywide_disaster_composes_hazards_without_double_counting(self):
        res = run_agent_simulation("citywide_disaster", True, "east", profile_id="expanded")
        self.assertEqual(res["mission_status"], "succeeded")
        self.assertNotIn("C4", res["destination"]["junction"])
        for closed in res["closed_roads"]:
            self.assertNotIn(closed, res["route"]["roads"])
        self.assertEqual(
            res["arrival_minutes"],
            res["response_minutes"] + res["pickup_minutes"] + res["transport_minutes"],
        )

    def test_failed_mission_reports_honestly_for_unreachable_patient_and_hospitals(self):
        # Unreachable patient on Classic (isolate B2: R3, R4, R8, R11)
        fail_patient = run_agent_simulation(
            "normal",
            True,
            "central",
            profile_id="classic",
            _override_closed_roads=frozenset({"R3", "R4", "R8", "R11"}),
        )
        self.assertEqual(fail_patient["mission_status"], "failed")
        self.assertIsNone(fail_patient["arrival_minutes"])
        self.assertIsNone(fail_patient["destination"])
        self.assertEqual(fail_patient["route"]["roads"], [])
        self.assertIn("No open route", fail_patient["failure_reason"])
        CitySnapshot.model_validate(fail_patient["snapshot"])

        # All hospitals full on Expanded
        fail_hosp = run_agent_simulation(
            "normal",
            True,
            "central",
            profile_id="expanded",
            _override_unavailable_hospitals=frozenset({"A5", "C4", "E2"}),
        )
        self.assertEqual(fail_hosp["mission_status"], "failed")
        self.assertIsNone(fail_hosp["arrival_minutes"])
        self.assertIn("No reachable, powered, accepting hospital", fail_hosp["failure_reason"])
        CitySnapshot.model_validate(fail_hosp["snapshot"])

    def test_all_160_combinations_validate_contracts_and_determinism(self):
        from agents.crises import CRISIS_ORDER

        count = 0
        for profile_id, locs in (
            ("classic", ("north", "central", "south")),
            ("expanded", ("north", "west", "central", "east", "south")),
        ):
            for cid in CRISIS_ORDER:
                for coordinated in (True, False):
                    for loc in locs:
                        r1 = run_agent_simulation(cid, coordinated, loc, profile_id=profile_id)
                        r2 = run_agent_simulation(cid, coordinated, loc, profile_id=profile_id)
                        self.assertEqual(r1, r2)
                        CitySnapshot.model_validate(r1["snapshot"])
                        if r1["mission_status"] == "succeeded":
                            self.assertEqual(
                                r1["arrival_minutes"],
                                r1["response_minutes"]
                                + r1["pickup_minutes"]
                                + r1["transport_minutes"],
                            )
                            for closed in r1["closed_roads"]:
                                self.assertNotIn(closed, r1["route"]["roads"])
                            self.assertNotIn(
                                r1["destination"]["junction"],
                                r1["unavailable_hospitals"],
                            )
                        count += 1
        self.assertEqual(count, 160)


if __name__ == "__main__":
    unittest.main()
