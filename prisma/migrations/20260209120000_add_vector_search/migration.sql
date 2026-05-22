-- Enable pgvector extension (Supabase supports this natively)
CREATE EXTENSION IF NOT EXISTS vector;

-- Add embedding columns for semantic search
-- Using 512 dimensions with OpenAI text-embedding-3-small
ALTER TABLE tasks ADD COLUMN embedding vector(512);
ALTER TABLE platforms ADD COLUMN embedding vector(512);

-- Create HNSW indexes for fast cosine similarity search
-- m=16 (connections per layer), ef_construction=64 (build quality)
CREATE INDEX tasks_embedding_idx ON tasks
  USING hnsw (embedding vector_cosine_ops)
  WITH (m = 16, ef_construction = 64);

CREATE INDEX platforms_embedding_idx ON platforms
  USING hnsw (embedding vector_cosine_ops)
  WITH (m = 16, ef_construction = 64);
