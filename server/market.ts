import type { CareerPath, MarketDemandSummary } from "../src/types.ts";

export function getMarketDemandForPath(path: CareerPath): MarketDemandSummary {
  const benchmarkRoles: Record<string, number> = {
    "machine-learning-engineer": 4280,
    "data-scientist": 5640,
    "full-stack-cloud-engineer": 9120,
    "backend-systems-engineer": 6850,
    "cybersecurity-analyst": 3490,
    "product-ui-engineer": 3910,
    "devops-sre-engineer": 4730,
    "embedded-iot-engineer": 2680,
  };

  const openRoles = benchmarkRoles[path.slug] ?? 3100;
  return {
    path_name: path.name,
    open_roles_estimate: openRoles,
    source: "market_benchmark",
    top_demanded_skills: path.required_skills
      .slice()
      .sort((a, b) => b.market_frequency - a.market_frequency)
      .slice(0, 6)
      .map((s) => ({ skill: s.skill_name, demand_pct: s.market_frequency })),
    coverage_confidence: path.required_skills.length >= 6 ? "High" : "Medium",
  };
}
