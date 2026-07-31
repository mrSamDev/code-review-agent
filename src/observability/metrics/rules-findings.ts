import { Counter, Histogram } from "prom-client";
import { register } from "./register.ts";

// Rules
export const rulesLoadedTotal = new Counter({
  name: "rules_loaded_total",
  help: "Total number of times rules were loaded for a repo",
  registers: [register],
});

export const rulesLoadErrorsTotal = new Counter({
  name: "rules_load_errors_total",
  help: "Total number of rule load failures",
  registers: [register],
});

export const rulesRenderedTokens = new Histogram({
  name: "rules_rendered_tokens",
  help: "Token count of rendered rules per review",
  buckets: [0, 50, 100, 250, 500, 750, 1000],
  registers: [register],
});

// Findings
export const findingsPostedTotal = new Counter({
  name: "findings_posted_total",
  help: "Total number of findings posted to Bitbucket",
  labelNames: ["category", "severity"] as const,
  registers: [register],
});

export const findingsByOutcome = new Counter({
  name: "findings_by_outcome_total",
  help: "Findings outcomes by memory strategy and terminal state",
  labelNames: ["strategy", "outcome"] as const,
  registers: [register],
});
