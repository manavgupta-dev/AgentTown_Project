import unittest

from agents.base import Agent, CityContext
from agents.electricity import ElectricityAgent
from agents.emergency import EmergencyAgent
from agents.map_data import PICKUP_MINUTES, get_city_map
from agents.traffic import TrafficAgent
from agents.waste import WasteAgent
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


if __name__ == "__main__":
    unittest.main()
