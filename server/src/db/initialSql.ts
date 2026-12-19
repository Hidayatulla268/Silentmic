/**
 * Embedded initial PostgreSQL schema so serverless bundlers (e.g. Vercel Functions)
 * never fail trying to locate drizzle/0000_initial.sql on disk at runtime.
 */
export const INITIAL_SCHEMA_SQL = `
DO $$ BEGIN
  CREATE TYPE "session_status" AS ENUM ('active', 'ended');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "question_status" AS ENUM ('pending', 'approved', 'answered', 'hidden');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "poll_type" AS ENUM ('mcq', 'text');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS "sessions" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "room_code" varchar(16) NOT NULL,
  "meeting_id" varchar(128),
  "title" varchar(160) NOT NULL,
  "settings" jsonb DEFAULT '{"requireApproval":false,"allowAnonymous":true,"slowModeSeconds":10,"locked":false,"profanityFilter":true}'::jsonb NOT NULL,
  "status" "session_status" DEFAULT 'active' NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "ended_at" timestamp with time zone
);

CREATE UNIQUE INDEX IF NOT EXISTS "sessions_room_code_uidx" ON "sessions" ("room_code");
CREATE INDEX IF NOT EXISTS "sessions_meeting_id_idx" ON "sessions" ("meeting_id");
CREATE INDEX IF NOT EXISTS "sessions_status_idx" ON "sessions" ("status");

CREATE TABLE IF NOT EXISTS "questions" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "session_id" uuid NOT NULL REFERENCES "sessions"("id") ON DELETE CASCADE,
  "content" text NOT NULL,
  "author_name" varchar(80),
  "is_anonymous" boolean DEFAULT true NOT NULL,
  "status" "question_status" DEFAULT 'approved' NOT NULL,
  "upvote_count" integer DEFAULT 0 NOT NULL,
  "is_pinned" boolean DEFAULT false NOT NULL,
  "device_hash" varchar(128) NOT NULL,
  "flagged_reason" varchar(255),
  "answered_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE INDEX IF NOT EXISTS "questions_session_status_idx" ON "questions" ("session_id", "status");
CREATE INDEX IF NOT EXISTS "questions_session_upvotes_idx" ON "questions" ("session_id", "upvote_count");
CREATE INDEX IF NOT EXISTS "questions_session_pinned_idx" ON "questions" ("session_id", "is_pinned");
CREATE INDEX IF NOT EXISTS "questions_device_created_idx" ON "questions" ("session_id", "device_hash", "created_at");

CREATE TABLE IF NOT EXISTS "upvotes" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "question_id" uuid NOT NULL REFERENCES "questions"("id") ON DELETE CASCADE,
  "device_hash" varchar(128) NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS "upvotes_question_device_uidx" ON "upvotes" ("question_id", "device_hash");
CREATE INDEX IF NOT EXISTS "upvotes_device_idx" ON "upvotes" ("device_hash");

CREATE TABLE IF NOT EXISTS "polls" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "session_id" uuid NOT NULL REFERENCES "sessions"("id") ON DELETE CASCADE,
  "type" "poll_type" DEFAULT 'mcq' NOT NULL,
  "question" varchar(280) NOT NULL,
  "options" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "is_active" boolean DEFAULT true NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "closed_at" timestamp with time zone
);

CREATE INDEX IF NOT EXISTS "polls_session_active_idx" ON "polls" ("session_id", "is_active");

CREATE TABLE IF NOT EXISTS "poll_responses" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "poll_id" uuid NOT NULL REFERENCES "polls"("id") ON DELETE CASCADE,
  "option_index" integer,
  "text_answer" text,
  "author_name" varchar(80),
  "is_anonymous" boolean DEFAULT true NOT NULL,
  "device_hash" varchar(128) NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS "poll_responses_poll_device_uidx" ON "poll_responses" ("poll_id", "device_hash");
CREATE INDEX IF NOT EXISTS "poll_responses_poll_option_idx" ON "poll_responses" ("poll_id", "option_index");

CREATE TABLE IF NOT EXISTS "session_presence" (
  "session_id" uuid NOT NULL REFERENCES "sessions"("id") ON DELETE CASCADE,
  "device_hash" varchar(128) NOT NULL,
  "last_seen_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS "session_presence_session_device_uidx" ON "session_presence" ("session_id", "device_hash");
CREATE INDEX IF NOT EXISTS "session_presence_session_seen_idx" ON "session_presence" ("session_id", "last_seen_at");
`;
