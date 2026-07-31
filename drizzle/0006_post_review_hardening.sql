-- Post-review hardening: HNSW indexes, memory_atoms recovery, runtime_events monthly index

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_name = 'memory_atoms'
  ) THEN
    CREATE TABLE memory_atoms (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      repo text NOT NULL,
      scope text NOT NULL,
      scope_value text,
      category text,
      lesson text NOT NULL,
      lesson_embedding vector(768),
      status atom_status DEFAULT 'shadow' NOT NULL,
      confidence integer DEFAULT 50,
      support_count integer DEFAULT 0,
      use_count integer DEFAULT 0,
      last_used_at timestamp,
      source_finding_ids jsonb,
      version integer DEFAULT 1,
      promoted_at timestamp,
      retired_at timestamp,
      retirement_reason text,
      created_at timestamp DEFAULT now() NOT NULL,
      updated_at timestamp DEFAULT now() NOT NULL
    );
  END IF;
END $$;

-- HNSW index on findings embeddings (requires pgvector >= 0.5.0)
CREATE INDEX IF NOT EXISTS findings_embedding_hnsw ON findings USING hnsw (message_embedding vector_cosine_ops);

-- HNSW index on memory_atoms embeddings
CREATE INDEX IF NOT EXISTS memory_atoms_embedding_hnsw ON memory_atoms USING hnsw (lesson_embedding vector_cosine_ops);

-- Monthly partitioning helper for runtime_events
CREATE INDEX IF NOT EXISTS runtime_events_monthly ON runtime_events USING btree (date_trunc('month', timestamp), event_type);
