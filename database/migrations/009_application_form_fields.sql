ALTER TABLE job_applications
  ADD COLUMN IF NOT EXISTS applicant_first_name VARCHAR(80),
  ADD COLUMN IF NOT EXISTS applicant_last_name VARCHAR(80),
  ADD COLUMN IF NOT EXISTS applicant_email VARCHAR(255),
  ADD COLUMN IF NOT EXISTS applicant_phone VARCHAR(30),
  ADD COLUMN IF NOT EXISTS professional_summary VARCHAR(1000),
  ADD COLUMN IF NOT EXISTS skills TEXT,
  ADD COLUMN IF NOT EXISTS recent_experience TEXT;
