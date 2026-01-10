-- Add admin read policies for Admin Dashboard
-- This allows users with admin role in user_roles table to view all data

-- Helper function to check if user is admin
CREATE OR REPLACE FUNCTION public.is_admin(user_id uuid)
RETURNS boolean AS $$
BEGIN
  RETURN EXISTS (
    SELECT 1 FROM public.user_roles
    WHERE user_roles.user_id = $1
    AND user_roles.role = 'admin'
  );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Profiles: Admins can view all profiles
CREATE POLICY "Admins can view all profiles"
  ON public.profiles
  FOR SELECT
  USING (is_admin(auth.uid()));

-- Projects: Admins can view all projects
CREATE POLICY "Admins can view all projects"
  ON public.projects
  FOR SELECT
  USING (is_admin(auth.uid()));

-- Jobs: Admins can view all jobs
CREATE POLICY "Admins can view all jobs"
  ON public.jobs
  FOR SELECT
  USING (is_admin(auth.uid()));

-- User Assets: Admins can view all assets
CREATE POLICY "Admins can view all user_assets"
  ON public.user_assets
  FOR SELECT
  USING (is_admin(auth.uid()));

-- AI Usage Analytics: Admins can view all analytics
CREATE POLICY "Admins can view all analytics"
  ON public.ai_usage_analytics
  FOR SELECT
  USING (is_admin(auth.uid()));

-- Breakdowns: Admins can view all breakdowns
CREATE POLICY "Admins can view all breakdowns"
  ON public.breakdowns
  FOR SELECT
  USING (is_admin(auth.uid()));

-- Scripts: Admins can view all scripts (if table exists)
DO $$
BEGIN
  IF EXISTS (SELECT FROM pg_tables WHERE schemaname = 'public' AND tablename = 'scripts') THEN
    EXECUTE 'CREATE POLICY "Admins can view all scripts" ON public.scripts FOR SELECT USING (is_admin(auth.uid()))';
  END IF;
END $$;

-- Chat Messages: Admins can view all chat messages (if table exists)
DO $$
BEGIN
  IF EXISTS (SELECT FROM pg_tables WHERE schemaname = 'public' AND tablename = 'chat_messages') THEN
    EXECUTE 'CREATE POLICY "Admins can view all chat_messages" ON public.chat_messages FOR SELECT USING (is_admin(auth.uid()))';
  END IF;
END $$;
