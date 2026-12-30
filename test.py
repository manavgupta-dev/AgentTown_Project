import unittest

from agents.base import Agent
from agents.electricity import ElectricityAgent
from agents.emergency import EmergencyAgent
from agents.map_data import get_city_map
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

    def test_larger_map_has_nine_junctions_and_twelve_roads(self):
        city_map = get_city_map()

        self.assertEqual(len(city_map["junctions"]), 9)
        self.assertEqual(len(city_map["roads"]), 12)
        self.assertEqual(len(city_map["hospitals"]), 2)

    def test_coordinated_blackout_and_closure_prioritize_hospital(self):
        result = run_agent_simulation("both", coordinated=True)

        self.assertEqual(result["backup_target"], "North Hospital")
        self.assertEqual(result["destination"]["hospital"], "North Hospital")
        self.assertEqual(result["arrival_minutes"], 22)
        self.assertNotIn("R1", result["route"]["roads"])
        self.assertEqual(
            {agent["id"] for agent in result["agents"]},
            {"emergency", "electricity", "traffic", "waste"},
        )

    def test_independent_agents_divert_and_add_waste_delay(self):
        result = run_agent_simulation("both", coordinated=False)

        self.assertEqual(result["backup_target"], "traffic signals")
        self.assertEqual(result["destination"]["hospital"], "South Hospital")
        self.assertEqual(result["arrival_minutes"], 27)
        self.assertIn("R10", result["route"]["roads"])

    def test_closed_road_is_excluded_from_route(self):
        result = run_agent_simulation("closure", coordinated=True)

        self.assertIn("R1", result["closed_roads"])
        self.assertNotIn("R1", result["route"]["roads"])


if __name__ == "__main__":
    unittest.main()
