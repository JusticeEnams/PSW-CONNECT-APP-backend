ALTER TABLE job_applications
  ADD COLUMN IF NOT EXISTS resume_data BYTEA,
  ADD COLUMN IF NOT EXISTS resume_name VARCHAR(255),
  ADD COLUMN IF NOT EXISTS resume_mime_type VARCHAR(120),
  ADD COLUMN IF NOT EXISTS cover_letter_data BYTEA,
  ADD COLUMN IF NOT EXISTS cover_letter_name VARCHAR(255),
  ADD COLUMN IF NOT EXISTS cover_letter_mime_type VARCHAR(120);

CREATE TABLE IF NOT EXISTS review_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  requester_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  addressee_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  message VARCHAR(500),
  status VARCHAR(20) NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'completed', 'declined')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ,
  CHECK (requester_id <> addressee_id)
);

CREATE UNIQUE INDEX IF NOT EXISTS review_requests_one_pending
  ON review_requests(requester_id, addressee_id) WHERE status = 'pending';
