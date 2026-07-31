import Redis from "ioredis";

const REDIS_URL = process.env.REDIS_URL ?? "redis://localhost:6379";

async function main() {
  const redis = new Redis(REDIS_URL, { lazyConnect: true });
  await redis.connect();

  // Delete delivery dedup keys
  const deliveryKeys = await redis.keys("delivery:*");
  if (deliveryKeys.length > 0) {
    await redis.del(...deliveryKeys);
    console.log(`Deleted ${deliveryKeys.length} delivery dedup key(s)`);
  } else {
    console.log("No delivery dedup keys found");
  }

  // Drain BullMQ "review" queue (all states)
  const bullKeyPatterns = ["bull:review:*"];
  let bullCount = 0;
  for (const pattern of bullKeyPatterns) {
    const keys = await redis.keys(pattern);
    if (keys.length > 0) {
      await redis.del(...keys);
      bullCount += keys.length;
    }
  }
  if (bullCount > 0) {
    console.log(`Deleted ${bullCount} BullMQ review queue key(s)`);
  } else {
    console.log("No BullMQ review queue keys found");
  }

  await redis.quit();
  console.log("Done — webhook dedup cleared, safe to resend.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
