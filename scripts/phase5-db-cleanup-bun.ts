#!/usr/bin/env bun
// Phase 5: Database Cleanup Script (Bun version)

import { Client } from "pg";
import { readFile } from "fs/promises";
import { writeFile } from "fs/promises";

async function main() {
  console.log("========================================");
  console.log("Phase 5: Database Cleanup");
  console.log("========================================");
  console.log("");

  const DATABASE_URL = process.env.DATABASE_URL;
  if (!DATABASE_URL) {
    console.log("❌ ERROR: DATABASE_URL not set");
    process.exit(1);
  }

  console.log("✅ DATABASE_URL:", DATABASE_URL.replace(/:[^:@]*@/, ':****@'));
  console.log("");

  const client = new Client({ 
    connectionString: DATABASE_URL,
    connectionTimeoutMillis: 10000,
  });

  try {
    console.log("🔌 Connecting to database...");
    await client.connect();
    console.log("✅ Connected successfully");
    console.log("");

    // Create backup
    console.log("📦 Creating backup...");
    const backupFile = `backup_phase5_${new Date().toISOString().replace(/[:.]/g, "-")}.sql`;
    const tables = ["memory_atoms", "consolidation_state", "author_bias_audit", "author_profiles"];
    let backupSQL = "-- Phase 5 Backup\n-- Created: " + new Date().toISOString() + "\n\n";
    
    for (const table of tables) {
      try {
        const result = await client.query(`SELECT * FROM ${table} LIMIT 1000`);
        if (result.rows.length > 0) {
          backupSQL += `\n-- Table: ${table} (${result.rows.length} rows)\n`;
          for (const row of result.rows) {
            const keys = Object.keys(row).join(", ");
            const values = Object.values(row).map(v => 
              v === null ? 'NULL' : 
              typeof v === 'string' ? `'${String(v).replace(/'/g, "''")}'` : 
              v instanceof Date ? `'${v.toISOString()}'` : 
              Array.isArray(v) ? `'${JSON.stringify(v)}'` :
              String(v)
            ).join(", ");
            backupSQL += `INSERT INTO ${table} (${keys}) VALUES (${values});\n`;
          }
        }
      } catch (err) {
        console.log(`  ⚠️  Table ${table} may not exist:`, err instanceof Error ? err.message : err);
      }
    }
    
    await writeFile(backupFile, backupSQL);
    console.log(`✅ Backup saved: ${backupFile}`);
    console.log("");

    // Execute migration
    console.log("📄 Executing migration: drizzle/0005_phase5_cleanup.sql");
    const sql = await readFile("./drizzle/0005_phase5_cleanup.sql", "utf8");
    
    // Split by semicolons and execute each statement
    const statements = sql.split(';').filter(s => s.trim() && !s.trim().startsWith('--'));
    console.log(`   Found ${statements.length} SQL statements`);
    
    for (let i = 0; i < statements.length; i++) {
      const stmt = statements[i].trim();
      if (!stmt) continue;
      
      try {
        await client.query(stmt);
        const preview = stmt.substring(0, 60).replace(/\n/g, ' ');
        console.log(`   ✅ Statement ${i + 1}: ${preview}...`);
      } catch (err) {
        console.error(`   ❌ Statement ${i + 1} failed:`, err instanceof Error ? err.message : err);
        throw err;
      }
    }
    
    console.log("✅ Migration executed successfully");
    console.log("");

    // Verify
    console.log("🔍 Verifying cleanup...");
    const result = await client.query(`
      SELECT tablename FROM pg_tables 
      WHERE schemaname = 'public' 
        AND tablename IN ('memory_atoms', 'consolidation_state', 'author_bias_audit', 'author_profiles')
    `);

    if (result.rows.length === 0) {
      console.log("✅ SUCCESS: All legacy tables dropped");
    } else {
      console.log("⚠️  Tables still exist:", result.rows.map(r => r.tablename));
    }
    console.log("");

    console.log("========================================");
    console.log("Phase 5 Complete! ✅");
    console.log("========================================");

  } catch (error) {
    console.error("");
    console.error("========================================");
    console.error("❌ Migration FAILED");
    console.error("========================================");
    console.error("");
    console.error("Error:", error instanceof Error ? error.message : error);
    console.error("");
    console.error("Stack trace:");
    console.error(error instanceof Error ? error.stack : "No stack trace");
    process.exit(1);
  } finally {
    await client.end();
  }
}

main();
