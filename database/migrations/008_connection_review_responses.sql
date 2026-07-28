ALTER TABLE review_requests
  ADD COLUMN IF NOT EXISTS rating SMALLINT CHECK (rating BETWEEN 1 AND 5),
  ADD COLUMN IF NOT EXISTS title VARCHAR(180),
  ADD COLUMN IF NOT EXISTS content TEXT;

ALTER TABLE review_requests DROP CONSTRAINT IF EXISTS review_requests_status_check;
ALTER TABLE review_requests
  ADD CONSTRAINT review_requests_status_check
  CHECK (status IN ('pending', 'completed', 'declined'));

CREATE INDEX IF NOT EXISTS review_requests_addressee_status
  ON review_requests(addressee_id, status, created_at DESC);
