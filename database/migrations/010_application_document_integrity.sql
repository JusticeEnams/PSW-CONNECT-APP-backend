ALTER TABLE job_applications
  ADD COLUMN IF NOT EXISTS resume_size_bytes INTEGER,
  ADD COLUMN IF NOT EXISTS cover_letter_size_bytes INTEGER;

UPDATE job_applications
   SET resume_size_bytes = OCTET_LENGTH(resume_data)
 WHERE resume_data IS NOT NULL AND resume_size_bytes IS NULL;

UPDATE job_applications
   SET cover_letter_size_bytes = OCTET_LENGTH(cover_letter_data)
 WHERE cover_letter_data IS NOT NULL AND cover_letter_size_bytes IS NULL;

ALTER TABLE job_applications
  DROP CONSTRAINT IF EXISTS job_applications_resume_size_check,
  DROP CONSTRAINT IF EXISTS job_applications_cover_letter_size_check;

ALTER TABLE job_applications
  ADD CONSTRAINT job_applications_resume_size_check
    CHECK (resume_size_bytes IS NULL OR resume_size_bytes BETWEEN 1 AND 8388608),
  ADD CONSTRAINT job_applications_cover_letter_size_check
    CHECK (cover_letter_size_bytes IS NULL OR cover_letter_size_bytes BETWEEN 1 AND 8388608);
