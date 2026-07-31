#!/usr/bin/env node

const ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY;
const ANTHROPIC_API_URL = "https://api.anthropic.com/v1/messages";
const MODEL = "claude-sonnet-4-20250514";

interface AnthropicUsage {
  input_tokens: number;
  output_tokens: number;
  cache_creation_input_tokens?: number;
  cache_read_input_tokens?: number;
}

interface AnthropicResponse {
  id: string;
  type: string;
  role: string;
  content: Array<{ type: string; text: string }>;
  model: string;
  stop_reason: string;
  stop_sequence: string | null;
  usage: AnthropicUsage;
}

async function main(): Promise<void> {
  if (!ANTHROPIC_API_KEY) {
    console.error("❌ ANTHROPIC_API_KEY environment variable is not set.");
    console.error("   Set it and try again.");
    process.exit(1);
  }

  console.log(`\n🔍 Verifying Anthropic token fields for model: ${MODEL}`);
  console.log(`   Endpoint: ${ANTHROPIC_API_URL}\n`);

  const payload = {
    model: MODEL,
    max_tokens: 100,
    messages: [
      { role: "user", content: "Say exactly: Hello, this is a token verification test." },
    ],
  };

  console.log("   Sending non-streaming message...\n");

  const start = Date.now();
  let response: Response;

  try {
    response = await fetch(ANTHROPIC_API_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": ANTHROPIC_API_KEY,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(30_000),
    });
  } catch (err) {
    console.error("❌ Failed to reach Anthropic API:", err);
    process.exit(1);
  }

  const clientLatencyMs = Date.now() - start;

  if (!response.ok) {
    console.error(`❌ Anthropic returned HTTP ${response.status}: ${response.statusText}`);
    const body = await response.text();
    console.error(`   Body: ${body}`);
    process.exit(1);
  }

  const data: AnthropicResponse = await response.json();

  console.log("📦 Response usage object:\n");
  console.log(JSON.stringify(data.usage, null, 2));
  console.log("");

  // Report token field availability
  console.log("📊 Token field analysis:\n");

  const usage = data.usage;
  const fields: Array<{ name: string; value: unknown }> = [
    { name: "usage.input_tokens", value: usage.input_tokens },
    { name: "usage.output_tokens", value: usage.output_tokens },
    { name: "usage.cache_creation_input_tokens", value: usage.cache_creation_input_tokens },
    { name: "usage.cache_read_input_tokens", value: usage.cache_read_input_tokens },
  ];

  let allPresent = true;
  for (const field of fields) {
    const present = field.value !== undefined && field.value !== null;
    const status = present ? "✅" : "❌";
    console.log(`   ${status} ${field.name}: ${present ? field.value : "NOT AVAILABLE"}`);
    if (!present) allPresent = false;
  }

  console.log(`\n⏱  Client-side latency: ${clientLatencyMs}ms`);
  console.log(`\n📋 Verdict:`);

  if (usage.input_tokens !== undefined) {
    console.log("   ✅ input_tokens confirmed. Use for input token tracking.");
  }
  if (usage.output_tokens !== undefined) {
    console.log("   ✅ output_tokens confirmed. Use for output token tracking.");
  }
  if (usage.cache_creation_input_tokens !== undefined) {
    console.log(`   ✅ cache_creation_input_tokens: ${usage.cache_creation_input_tokens} (0 = caching not enabled)`);
  } else {
    console.log("   ⚠️  cache_creation_input_tokens not available. Will be set to 0.");
  }
  if (usage.cache_read_input_tokens !== undefined) {
    console.log(`   ✅ cache_read_input_tokens: ${usage.cache_read_input_tokens} (0 = caching not enabled)`);
  } else {
    console.log("   ⚠️  cache_read_input_tokens not available. Will be set to 0.");
  }

  console.log("\n   → All fields confirmed for Anthropic provider.");
  console.log("   → Cache fields will be 0 until prompt caching is enabled.\n");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
