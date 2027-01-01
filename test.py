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


class Phase18HospitalAgentTests(unittest.TestCase):
    def test_hospital_resource_initialization_and_independent_pools(self):
        from agents.hospital import HospitalAgent

        cmap = server.get_agent_map(profile="expanded")
        self.assertEqual(len(cmap["initial_hospitals"]), 3)
        for h in cmap["initial_hospitals"]:
            g, icu = h["general"], h["icu"]
            self.assertEqual(g["available"], g["total"] - g["occupied"] - g["reserved"])
            self.assertEqual(icu["available"], icu["total"] - icu["occupied"] - icu["reserved"])
            self.assertGreaterEqual(g["available"], 0)
            self.assertGreaterEqual(icu["available"], 0)
            # Independent pools: total_available equals sum of distinct pools
            self.assertEqual(h["total_available"], g["available"] + icu["available"])
        self.assertEqual(HospitalAgent().id, "hospital")

    def test_patient_severity_validation_and_critical_icu_tiebreak(self):
        with self.assertRaises(ValidationError):
            ScenarioConfig(patient_severity="unknown")  # type: ignore[arg-type]
        with self.assertRaises(ValueError):
            run_agent_simulation("normal", True, "central", patient_severity="unknown")

        # Classic central tie (7m each): urgent -> A3 (60% gen < 66.7%), critical -> C3 (50% ICU < 83.3%)
        urg = run_agent_simulation("normal", True, "central", profile_id="classic", patient_severity="urgent")
        crit = run_agent_simulation("normal", True, "central", profile_id="classic", patient_severity="critical")
        self.assertEqual(urg["required_resource"], "general")
        self.assertEqual(urg["destination"]["junction"], "A3")
        self.assertEqual(crit["required_resource"], "icu")
        self.assertEqual(crit["destination"]["junction"], "C3")

    def test_icu_exhaustion_redirects_critical_and_fails_when_all_icu_full(self):
        # Expanded central with C4 ICU exhausted -> critical patient redirected to A5 or E2
        res = run_agent_simulation(
            "normal",
            True,
            "central",
            profile_id="expanded",
            patient_severity="critical",
            _override_exhausted_icu=frozenset({"C4"}),
        )
        self.assertEqual(res["mission_status"], "succeeded")
        self.assertNotEqual(res["destination"]["junction"], "C4")
        c4_eval = next(e for e in res["hospital_evaluations"] if e["junction"] == "C4")
        self.assertFalse(c4_eval["eligible"])
        self.assertEqual(c4_eval["reason_code"], "no_icu_beds")

        # All ICU exhausted -> honest failed mission, zero fake destination
        fail = run_agent_simulation(
            "normal",
            True,
            "central",
            profile_id="expanded",
            patient_severity="critical",
            _override_exhausted_icu=frozenset({"A5", "C4", "E2"}),
        )
        self.assertEqual(fail["mission_status"], "failed")
        self.assertIsNone(fail["destination"])
        self.assertEqual(fail["reservation"]["status"], "rejected")
        self.assertIn("ICU", fail["failure_reason"])

    def test_reservation_lifecycle_duplicate_overflow_idempotency_and_release(self):
        from agents.hospital import BedPoolState, HospitalAgent, HospitalResourceState

        agent = HospitalAgent()
        st = HospitalResourceState(
            id="hospital-test",
            name="Test Hospital",
            junction="T1",
            district="test",
            general=BedPoolState(total=2, occupied=1),
            icu=BedPoolState(total=1, occupied=1),
        )
        reservations: dict = {}

        # ICU exhausted -> rejected
        rej = agent.reserve(st, "m-icu", "icu", reservations)
        self.assertEqual(rej.status, "rejected")
        self.assertEqual(st.icu.reserved, 0)

        # General reserve succeeds
        r1 = agent.reserve(st, "m-1", "general", reservations)
        self.assertEqual(r1.status, "reserved")
        self.assertEqual(st.general.available, 0)

        # Duplicate reserve for same mission returns existing reservation (no double decrement)
        r1_dup = agent.reserve(st, "m-1", "general", reservations)
        self.assertIs(r1_dup, r1)
        self.assertEqual(st.general.reserved, 1)

        # Overflow prevented for second mission
        r2 = agent.reserve(st, "m-2", "general", reservations)
        self.assertEqual(r2.status, "rejected")
        self.assertEqual(st.general.reserved, 1)

        # Release returns bed to available
        agent.release(st, r1)
        self.assertEqual(r1.status, "released")
        self.assertEqual(st.general.available, 1)

        # Reserve again + idempotent admit
        r3 = agent.reserve(st, "m-3", "general", reservations)
        agent.admit(st, r3)
        agent.admit(st, r3)  # second call must NOT consume another bed
        self.assertEqual(r3.status, "admitted")
        self.assertEqual(st.general.occupied, 2)
        self.assertEqual(st.general.reserved, 0)
        self.assertEqual(st.general.available, 0)

    def test_state_isolation_across_runs_and_hospital_decisions_recorded(self):
        r1 = run_agent_simulation("hospital_overcapacity", True, "central", profile_id="expanded")
        r2 = run_agent_simulation("normal", True, "central", profile_id="expanded")
        # Overcapacity must NOT leak into subsequent normal run
        c4_after = next(h for h in r2["hospital_states_initial"] if h["junction"] == "C4")
        self.assertFalse(c4_after["admission_suspended"])
        self.assertGreater(c4_after["general"]["available"], 0)
        # Normal run does not leak occupied increment across independent runs
        r3 = run_agent_simulation("normal", True, "central", profile_id="expanded")
        self.assertEqual(r2["hospital_states_initial"], r3["hospital_states_initial"])
        self.assertEqual(r2["hospital_states_final"], r3["hospital_states_final"])

        # Hospital Agent decision records exist and reference real facility ID
        snap = CitySnapshot.model_validate(r1["snapshot"])
        hosp_decs = [d for d in snap.decisions if d.source_agent == "hospital"]
        self.assertGreaterEqual(len(hosp_decs), 2)
        self.assertEqual(
            {d.decision_type for d in hosp_decs},
            {"bed_reservation", "patient_admission"},
        )

        # Power rejection recorded properly during blackout
        blk = run_agent_simulation("blackout", False, "north", profile_id="classic")
        a3_eval = next(e for e in blk["hospital_evaluations"] if e["junction"] == "A3")
        self.assertFalse(a3_eval["eligible"])
        self.assertEqual(a3_eval["reason_code"], "insufficient_power")


class Phase19SpecializedAgentsTests(unittest.TestCase):
    def test_fire_rescue_response_routing_and_containment_on_expanded(self):
        res = run_agent_simulation("building_fire", True, "central", profile_id="expanded")
        fr = res["fire_response"]
        self.assertTrue(fr["active"])
        self.assertEqual(fr["status"], "contained")
        self.assertIn(fr["station_junction"], {"B1", "D5"})
        self.assertEqual(fr["incident_junction"], "B3")
        self.assertEqual(fr["route_nodes"][0], fr["station_junction"])
        self.assertEqual(fr["route_nodes"][-1], "B3")
        self.assertEqual(fr["total_minutes"], fr["response_minutes"] + fr["suppression_minutes"])
        for closed in res["closed_roads"]:
            self.assertNotIn(closed, fr["route_roads"])
        CitySnapshot.model_validate(res["snapshot"])

    def test_fire_rescue_honestly_unavailable_on_classic_and_failed_when_unreachable(self):
        classic_fire = run_agent_simulation("building_fire", True, "central", profile_id="classic")
        self.assertEqual(classic_fire["fire_response"]["status"], "unavailable")
        self.assertEqual(classic_fire["fire_response"]["route_roads"], [])

        # Isolate B3 in Expanded City so neither B1 nor D5 can reach it
        from agents.base import CityContext
        from agents.fire import FireRescueAgent
        from agents.map_data import EXPANDED_PROFILE

        isolated = frozenset(
            r["id"]
            for r in EXPANDED_PROFILE.roads
            if r["start"] == "B3" or r["end"] == "B3"
        )
        ctx = CityContext(
            crisis_name="building_fire",
            blackout=False,
            closed_roads=isolated,
            emergency_junction="C3",
            profile=EXPANDED_PROFILE,
            fire_junction="B3",
        )
        fail_fr = FireRescueAgent().respond(ctx, "none")
        self.assertEqual(fail_fr["status"], "failed")
        self.assertIsNone(fail_fr["response_minutes"])

    def test_weather_agent_classification_and_zero_duplicated_penalties(self):
        flood = run_agent_simulation("urban_flooding", True, "south", profile_id="expanded")
        wa = flood["weather_assessment"]
        self.assertTrue(wa["active"])
        self.assertEqual(wa["severity"], "severe")
        self.assertEqual(set(wa["flood_closed_roads"]), {"R13", "R14", "R28"})
        self.assertIn("south", wa["affected_districts"])
        # Confirm no duplicate flood penalty added to road weights
        self.assertEqual(
            flood["arrival_minutes"],
            flood["response_minutes"] + flood["pickup_minutes"] + flood["transport_minutes"],
        )

        clear = run_agent_simulation("normal", True, "central", profile_id="expanded")
        self.assertFalse(clear["weather_assessment"]["active"])
        self.assertEqual(clear["weather_assessment"]["severity"], "none")

    def test_infrastructure_agent_accessibility_and_recovery_eligibility(self):
        dis = run_agent_simulation("citywide_disaster", True, "east", profile_id="expanded")
        ia = dis["infrastructure_assessment"]
        self.assertEqual(ia["status"], "degraded")
        self.assertEqual(ia["open_roads_count"] + ia["closed_roads_count"], 40)
        self.assertIn("signal_timing_mitigation", ia["resolved_interventions"])
        self.assertTrue(any(p.startswith("road_reopening_pending") for p in ia["pending_recovery"]))
        self.assertEqual(dis["fire_response"]["status"], "contained")
        self.assertIn("fire_contained:B3", ia["resolved_interventions"])

    def test_state_isolation_across_new_agents(self):
        dis = run_agent_simulation("citywide_disaster", True, "east", profile_id="expanded")
        norm = run_agent_simulation("normal", True, "central", profile_id="expanded")
        self.assertTrue(dis["fire_response"]["active"])
        self.assertFalse(norm["fire_response"]["active"])
        self.assertFalse(norm["weather_assessment"]["active"])
        self.assertEqual(norm["infrastructure_assessment"]["status"], "nominal")


class Phase20FinalIntelligenceTests(unittest.TestCase):
    def test_custom_crisis_validation_rejects_invalid_payloads(self):
        from pydantic import ValidationError
        from agents.contracts import ScenarioConfig

        # custom requires custom_hazards
        with self.assertRaises(ValidationError):
            ScenarioConfig(profile="expanded", crisis="custom")

        # preset forbids custom_hazards
        with self.assertRaises(ValidationError):
            ScenarioConfig(
                profile="expanded",
                crisis="normal",
                custom_hazards={"building_fire": True},
            )

        # unknown hazard key rejected
        with self.assertRaises(ValidationError):
            ScenarioConfig(
                profile="expanded",
                crisis="custom",
                custom_hazards={"earthquake": True},
            )

        # direct simulation call validation
        with self.assertRaises(ValueError):
            run_agent_simulation("custom", True, "central", profile_id="expanded")
        with self.assertRaises(ValueError):
            run_agent_simulation(
                "normal",
                True,
                "central",
                profile_id="expanded",
                custom_hazards={"blackout": True},
            )

    def test_combined_custom_hazards_and_duplicate_penalty_prevention(self):
        from agents.crises import compose_custom_crisis
        from agents.map_data import EXPANDED_PROFILE

        # Both traffic_congestion and building_fire affect R30 (and building_fire closes R6, R7)
        cdef = compose_custom_crisis(
            EXPANDED_PROFILE,
            {
                "traffic_congestion": True,
                "building_fire": True,
                "urban_flooding": True,
                "blackout": True,
                "road_closure": True,
                "hospital_overcapacity": True,
                "waste_crisis": True,
            },
        )
        # Closed roads must never also carry partial congestion or flood penalties
        all_closed = cdef.all_closed_roads
        self.assertFalse(all_closed.intersection(cdef.congestion_delays.keys()))
        self.assertFalse(all_closed.intersection(cdef.flood_delays.keys()))
        # R30 delay uses max(4, 3) = 4, NEVER sum 7
        self.assertEqual(cdef.congestion_delays["R30"], 4)

        res = run_agent_simulation(
            "custom",
            True,
            "central",
            profile_id="expanded",
            custom_hazards={
                "traffic_congestion": True,
                "building_fire": True,
                "urban_flooding": True,
                "blackout": True,
                "hospital_overcapacity": True,
            },
        )
        self.assertEqual(res["crisis"], "custom")
        self.assertTrue(res["fire_response"]["active"])
        self.assertEqual(res["fire_response"]["status"], "contained")
        self.assertTrue(res["weather_assessment"]["active"])
        self.assertNotEqual(res["destination"]["junction"], "C4")
        self.assertEqual(
            res["arrival_minutes"],
            res["response_minutes"] + res["pickup_minutes"] + res["transport_minutes"],
        )

    def test_custom_fire_unavailable_on_classic_and_hospital_exclusion(self):
        res_classic = run_agent_simulation(
            "custom",
            True,
            "central",
            profile_id="classic",
            custom_hazards={"building_fire": True, "hospital_overcapacity": True},
        )
        self.assertTrue(res_classic["fire_response"]["active"])
        self.assertEqual(res_classic["fire_response"]["status"], "unavailable")
        self.assertEqual(res_classic["destination"]["junction"], "C3")

    def test_unreachable_mission_scores_zero_emergency_performance(self):
        from agents.map_data import CLASSIC_PROFILE

        isolated = frozenset(r["id"] for r in CLASSIC_PROFILE.roads if "B2" in (r["start"], r["end"]))
        res = run_agent_simulation(
            "custom",
            True,
            "central",
            profile_id="classic",
            custom_hazards={"road_closure": True},
            _override_closed_roads=isolated,
        )
        self.assertEqual(res["mission_status"], "failed")
        hs = res["health_score"]
        self.assertTrue(0.0 <= hs["score"] <= 100.0)
        mission_comp = next(c for c in hs["components"] if c["id"] == "emergency_performance")
        self.assertEqual(mission_comp["score"], 0.0)

    def test_health_score_bounds_determinism_and_fairness(self):
        from agents.health import compute_city_health_score

        r1 = run_agent_simulation("citywide_disaster", True, "east", profile_id="expanded")
        r2 = run_agent_simulation("citywide_disaster", True, "east", profile_id="expanded")
        self.assertEqual(r1["health_score"], r2["health_score"])
        self.assertTrue(0.0 <= r1["health_score"]["score"] <= 100.0)
        self.assertEqual(r1["snapshot"]["metrics"]["health_score"], r1["health_score"]["score"])

        # Same inputs evaluated with identical scoring rules regardless of mode
        s_on = compute_city_health_score(
            total_roads=40,
            closed_roads_count=3,
            total_hospitals=3,
            powered_hospitals_count=2,
            blackout=True,
            backup_target="traffic signals",
            hospital_states_final=r1["hospital_states_final"],
            required_resource="general",
            mission_status="succeeded",
            total_mission_minutes=20,
            unresolved_hazards=[],
            fire_status="contained",
        )
        s_off = compute_city_health_score(
            total_roads=40,
            closed_roads_count=3,
            total_hospitals=3,
            powered_hospitals_count=2,
            blackout=True,
            backup_target="traffic signals",
            hospital_states_final=r1["hospital_states_final"],
            required_resource="general",
            mission_status="succeeded",
            total_mission_minutes=20,
            unresolved_hazards=[],
            fire_status="contained",
        )
        self.assertEqual(s_on, s_off)

        # Missing metrics explicitly reported and scored 0
        missing = compute_city_health_score(
            total_roads=0,
            closed_roads_count=0,
            total_hospitals=0,
            powered_hospitals_count=0,
            blackout=False,
            backup_target="none",
            hospital_states_final=None,
            required_resource="general",
            mission_status="succeeded",
            total_mission_minutes=None,
            unresolved_hazards=[],
        )
        self.assertEqual(missing["score"], 10.0)  # only hazard containment (0 hazards)
        self.assertIn("total_roads", missing["missing_metrics"])
        self.assertIn("total_hospitals", missing["missing_metrics"])
        self.assertIn("hospital_states_final", missing["missing_metrics"])
        self.assertIn("total_mission_minutes", missing["missing_metrics"])

    def test_custom_and_preset_state_isolation(self):
        c_res = run_agent_simulation(
            "custom",
            True,
            "central",
            profile_id="expanded",
            custom_hazards={"building_fire": True, "blackout": True, "waste_crisis": True},
        )
        p_res = run_agent_simulation("normal", True, "central", profile_id="expanded")
        self.assertTrue(c_res["fire_response"]["active"])
        self.assertFalse(p_res["fire_response"]["active"])
        self.assertGreater(p_res["health_score"]["score"], c_res["health_score"]["score"])
        normal_hosp = next(
            c for c in p_res["health_score"]["components"] if c["id"] == "hospital_readiness"
        )
        self.assertGreater(normal_hosp["score"], 0.0)


class DeploymentReadinessTests(unittest.TestCase):
    def test_health_endpoint_returns_ok(self):
        from server import health_check

        payload = health_check()
        self.assertEqual(payload, {"status": "ok", "service": "agenttown-api"})

    def test_allowed_origins_env_handling_and_wildcard_rejected(self):
        import os
        from unittest.mock import patch
        from server import DEFAULT_ALLOWED_ORIGINS, get_allowed_origins

        with patch.dict(os.environ, {"ALLOWED_ORIGINS": ""}, clear=False):
            self.assertEqual(get_allowed_origins(), DEFAULT_ALLOWED_ORIGINS)

        with patch.dict(
            os.environ,
            {
                "ALLOWED_ORIGINS": "https://example.vercel.app/, *, https://preview.vercel.app, https://example.vercel.app"
            },
            clear=False,
        ):
            origins = get_allowed_origins()
            self.assertIn("https://example.vercel.app", origins)
            self.assertIn("https://preview.vercel.app", origins)
            self.assertNotIn("*", origins)
            self.assertEqual(origins.count("https://example.vercel.app"), 1)
            for dev_origin in DEFAULT_ALLOWED_ORIGINS:
                self.assertIn(dev_origin, origins)


if __name__ == "__main__":
    unittest.main()
