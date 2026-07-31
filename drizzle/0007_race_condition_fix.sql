-- Fix cross-commit race conditions in review_jobs
-- Old (repo,prId) unique constraint caused new pushes to overwrite existing rows,
-- meaning a worker finishing a stale commit could mark a fresh commit as "done".

ALTER TABLE review_jobs DROP CONSTRAINT IF EXISTS review_jobs_repo_pr_unique;

-- New constraint: each (repo, prId, commitSha) triplet is unique.
-- This ensures re-pushes create a new row; stale workers can only affect their own commit's state.
ALTER TABLE review_jobs ADD CONSTRAINT review_jobs_repo_pr_commit_unique UNIQUE (repo, pr_id, commit_sha);
