-- Clean Lanka: Remove automatic 14-day worker profile unlisting / expiry (2026-12-25)
-- Approved workers remain active and eligible to apply even while Police Clearance / GN Certificate
-- or other verification documents are still pending. After 14 days, Admins receive a reminder
-- notification in the Admin Dashboard to ask permission before sending Email & WhatsApp reminders.
-- Rejecting a worker or requesting more information still hides the worker immediately.

-- 1. Update worker_apply_to_job so approved & available workers are not blocked after 14 days.
CREATE OR REPLACE FUNCTION public.worker_apply_to_job(p_job_id uuid, p_message text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  w public.worker_profiles%ROWTYPE;
  a public.job_applications%ROWTYPE;
  result jsonb;
BEGIN
  SELECT * INTO w FROM public.worker_profiles WHERE user_id = auth.uid() FOR UPDATE;
  IF w.id IS NULL THEN
    RAISE EXCEPTION 'A registered Worker account is required.' USING ERRCODE = '42501';
  END IF;
  IF NOT (w.verification_status = 'approved' AND w.is_available IS TRUE) IS TRUE THEN
    RAISE EXCEPTION 'Approval, availability status are required to apply.';
  END IF;
  IF p_message IS NULL OR length(trim(p_message)) NOT BETWEEN 1 AND 3500 THEN
    RAISE EXCEPTION 'Write an application message of 1 to 3500 characters.';
  END IF;
  SELECT * INTO a FROM public.job_applications WHERE job_id = p_job_id AND worker_id = w.id LIMIT 1;
  IF a.status = 'rejected' THEN
    RAISE EXCEPTION 'This application has been rejected.';
  END IF;
  result := public.worker_job_chat(p_job_id, 'Application: ' || left(trim(p_message), 3487));
  IF a.id IS NULL THEN
    INSERT INTO public.job_applications(job_id, worker_id, message, status)
    VALUES (p_job_id, w.id, trim(p_message), 'pending');
  END IF;
  RETURN result;
END;
$$;
REVOKE ALL ON FUNCTION public.worker_apply_to_job(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.worker_apply_to_job(uuid, text) TO authenticated;

-- 2. Prevent automatic 14-day hiding in public worker listings & RLS policies while keeping
--    approved_at intact so the Admin Dashboard triggers the 14-day missing-documents reminder.
CREATE OR REPLACE FUNCTION public.cl_prevent_14day_worker_auto_expiry()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF NEW.verification_status = 'approved'
     AND COALESCE(NEW.police_clearance_status, '') <> 'verified'
     AND COALESCE(NEW.gn_certificate_status, '') <> 'verified' THEN
    IF NEW.approved_at IS NULL THEN
      NEW.approved_at := now();
    END IF;
    -- Keep temporary_booking_until active indefinitely so legacy > now() checks never auto-hide.
    NEW.temporary_booking_until := '2099-12-31 23:59:59+00'::timestamptz;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_cl_prevent_14day_worker_auto_expiry ON public.worker_profiles;
CREATE TRIGGER trg_cl_prevent_14day_worker_auto_expiry
BEFORE INSERT OR UPDATE OF verification_status, temporary_booking_until, police_clearance_status, gn_certificate_status
ON public.worker_profiles
FOR EACH ROW
EXECUTE FUNCTION public.cl_prevent_14day_worker_auto_expiry();

-- 3. Restore any currently approved workers whose 14-day temporary window already elapsed.
UPDATE public.worker_profiles
SET temporary_booking_until = '2099-12-31 23:59:59+00'::timestamptz,
    approved_at = COALESCE(approved_at, reviewed_at, created_at, now())
WHERE verification_status = 'approved'
  AND COALESCE(police_clearance_status, '') <> 'verified'
  AND COALESCE(gn_certificate_status, '') <> 'verified';
