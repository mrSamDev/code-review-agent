#!/usr/bin/env node

const OLLAMA_URL = process.env.OLLAMA_URL || "http://localhost:11434";
const MODEL = process.env.OLLAMA_MODEL || "qwen2.5:latest";

interface OllamaChatResponse {
  model: string;
  created_at: string;
  message?: { role: string; content: string };
  done: boolean;
  eval_count?: number;
  eval_duration?: number;
  prompt_eval_count?: number;
  prompt_eval_duration?: number;
  total_duration?: number;
  load_duration?: number;
}

async function main(): Promise<void> {
  console.log(`\n🔍 Verifying Ollama token fields for model: ${MODEL}`);
  console.log(`   Endpoint: ${OLLAMA_URL}/api/chat\n`);

  const payload = {
    model: MODEL,
    messages: [
      { role: "user", content: "Say exactly: Hello, this is a token verification test." },
    ],
    stream: false,
  };

  console.log("   Sending non-streaming chat request...\n");

  const start = Date.now();
  let response: Response;

  try {
    response = await fetch(`${OLLAMA_URL}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(30_000),
    });
  } catch (err) {
    console.error("❌ Failed to reach Ollama:", err);
    process.exit(1);
  }

  const clientLatencyMs = Date.now() - start;

  if (!response.ok) {
    console.error(`❌ Ollama returned HTTP ${response.status}: ${response.statusText}`);
    const body = await response.text();
    console.error(`   Body: ${body}`);
    process.exit(1);
  }

  const data: OllamaChatResponse = await response.json();

  console.log("📦 Full response fields:\n");
  console.log(JSON.stringify(data, null, 2));
  console.log("");

  // Report token field availability
  console.log("📊 Token field analysis:\n");

  const fields: Array<{ name: string; value: unknown }> = [
    { name: "eval_count", value: data.eval_count },
    { name: "eval_duration", value: data.eval_duration },
    { name: "prompt_eval_count", value: data.prompt_eval_count },
    { name: "prompt_eval_duration", value: data.prompt_eval_duration },
    { name: "total_duration", value: data.total_duration },
    { name: "load_duration", value: data.load_duration },
  ];

  let allPresent = true;
  for (const field of fields) {
    const present = field.value !== undefined && field.value !== null;
    const status = present ? "✅" : "❌";
    console.log(`   ${status} ${field.name}: ${present ? field.value : "NOT AVAILABLE"}`);
    if (!present) allPresent = false;
  }

  console.log(`\n⏱  Client-side latency: ${clientLatencyMs}ms`);

  if (data.eval_duration) {
    const serverDurationMs = data.eval_duration / 1_000_000;
    console.log(`⏱  Server-side eval duration: ${serverDurationMs.toFixed(2)}ms`);
  }

  console.log("\n📋 Verdict:");
  if (allPresent) {
    console.log("   ✅ All token fields confirmed available. Easy win for token tracking.");
    console.log("   Ollama provider can use eval_count for output tokens,");
    console.log("   prompt_eval_count for input tokens, and eval_duration for latency.");
  } else {
    console.log("   ⚠️  Some token fields are missing.");
    if (data.eval_count === undefined || data.eval_count === null) {
      console.log("   → eval_count not available: fall back to tiktoken estimation for output tokens.");
    }
    if (data.prompt_eval_count === undefined || data.prompt_eval_count === null) {
      console.log("   → prompt_eval_count not available: use tiktoken for input tokens.");
    }
    console.log("   Ollama provider: use tiktoken fallback for missing fields.");
  }

  console.log("");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
