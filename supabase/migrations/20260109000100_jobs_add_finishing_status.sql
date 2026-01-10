-- Allow additional job statuses used by async providers (Replicate webhook workflow)
-- Note: This assumes the jobs table currently has a CHECK constraint on status.

DO $$
BEGIN
  -- Drop any existing status check constraint (name can vary)
  IF EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.jobs'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%status%IN%'
  ) THEN
    EXECUTE (
      SELECT format('ALTER TABLE public.jobs DROP CONSTRAINT %I', conname)
      FROM pg_constraint
      WHERE conrelid = 'public.jobs'::regclass
        AND contype = 'c'
        AND pg_get_constraintdef(oid) ILIKE '%status%IN%'
      LIMIT 1
    );
  END IF;

  -- Re-add a broader constraint compatible with existing codepaths.
  ALTER TABLE public.jobs
    ADD CONSTRAINT jobs_status_check
    CHECK (status IN (
      'pending',
      'queued',
      'processing',
      'running',
      'finishing',
      'done',
      'completed',
      'failed',
      'error'
    ));
END $$;
