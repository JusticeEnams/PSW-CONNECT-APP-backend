-- Allow nurses to use the same care-professional workflows as PSWs.
DO $$
DECLARE
  role_type_name text;
  check_constraint record;
BEGIN
  SELECT t.typname
    INTO role_type_name
    FROM pg_attribute a
    JOIN pg_class c ON c.oid = a.attrelid
    JOIN pg_type t ON t.oid = a.atttypid
   WHERE c.relname = 'users'
     AND a.attname = 'primary_role'
     AND t.typtype = 'e';

  IF role_type_name IS NOT NULL THEN
    EXECUTE format('ALTER TYPE %I ADD VALUE IF NOT EXISTS %L', role_type_name, 'nurse');
  ELSE
    FOR check_constraint IN
      SELECT conname
        FROM pg_constraint
       WHERE conrelid = 'users'::regclass
         AND contype = 'c'
         AND pg_get_constraintdef(oid) ILIKE '%primary_role%'
    LOOP
      EXECUTE format('ALTER TABLE users DROP CONSTRAINT %I', check_constraint.conname);
    END LOOP;

    ALTER TABLE users
      ADD CONSTRAINT users_primary_role_check
      CHECK (primary_role IN ('psw', 'nurse', 'employer'));
  END IF;
END $$;
