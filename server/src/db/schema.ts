import {
  pgTable,
  uuid,
  varchar,
  text,
  boolean,
  integer,
  timestamp,
  jsonb,
  uniqueIndex,
  index,
  pgEnum,
} from 'drizzle-orm/pg-core';

export interface SessionSettings {
  requireApproval: boolean;
  allowAnonymous: boolean;
  slowModeSeconds: number;
  locked: boolean;
  profanityFilter: boolean;
}

export const DEFAULT_SESSION_SETTINGS: SessionSettings = {
  requireApproval: false,
  allowAnonymous: true,
  slowModeSeconds: 10,
  locked: false,
  profanityFilter: true,
};

export const sessionStatusEnum = pgEnum('session_status', ['active', 'ended']);
export const questionStatusEnum = pgEnum('question_status', [
  'pending',
  'approved',
  'answered',
  'hidden',
]);
export const pollTypeEnum = pgEnum('poll_type', ['mcq', 'text']);

export const sessions = pgTable(
  'sessions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    roomCode: varchar('room_code', { length: 16 }).notNull(),
    meetingId: varchar('meeting_id', { length: 128 }),
    title: varchar('title', { length: 160 }).notNull(),
    settings: jsonb('settings').$type<SessionSettings>().notNull().default(DEFAULT_SESSION_SETTINGS),
    status: sessionStatusEnum('status').notNull().default('active'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    endedAt: timestamp('ended_at', { withTimezone: true }),
  },
  (table) => [
    uniqueIndex('sessions_room_code_uidx').on(table.roomCode),
    index('sessions_meeting_id_idx').on(table.meetingId),
    index('sessions_status_idx').on(table.status),
  ],
);

export const questions = pgTable(
  'questions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    sessionId: uuid('session_id')
      .notNull()
      .references(() => sessions.id, { onDelete: 'cascade' }),
    content: text('content').notNull(),
    authorName: varchar('author_name', { length: 80 }),
    isAnonymous: boolean('is_anonymous').notNull().default(true),
    status: questionStatusEnum('status').notNull().default('approved'),
    upvoteCount: integer('upvote_count').notNull().default(0),
    isPinned: boolean('is_pinned').notNull().default(false),
    deviceHash: varchar('device_hash', { length: 128 }).notNull(),
    flaggedReason: varchar('flagged_reason', { length: 255 }),
    answeredAt: timestamp('answered_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('questions_session_status_idx').on(table.sessionId, table.status),
    index('questions_session_upvotes_idx').on(table.sessionId, table.upvoteCount),
    index('questions_session_pinned_idx').on(table.sessionId, table.isPinned),
    index('questions_device_created_idx').on(table.sessionId, table.deviceHash, table.createdAt),
  ],
);

export const upvotes = pgTable(
  'upvotes',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    questionId: uuid('question_id')
      .notNull()
      .references(() => questions.id, { onDelete: 'cascade' }),
    deviceHash: varchar('device_hash', { length: 128 }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('upvotes_question_device_uidx').on(table.questionId, table.deviceHash),
    index('upvotes_device_idx').on(table.deviceHash),
  ],
);

export const polls = pgTable(
  'polls',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    sessionId: uuid('session_id')
      .notNull()
      .references(() => sessions.id, { onDelete: 'cascade' }),
    type: pollTypeEnum('type').notNull().default('mcq'),
    question: varchar('question', { length: 280 }).notNull(),
    options: jsonb('options').$type<string[]>().notNull().default([]),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    closedAt: timestamp('closed_at', { withTimezone: true }),
  },
  (table) => [
    index('polls_session_active_idx').on(table.sessionId, table.isActive),
  ],
);

export const pollResponses = pgTable(
  'poll_responses',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    pollId: uuid('poll_id')
      .notNull()
      .references(() => polls.id, { onDelete: 'cascade' }),
    optionIndex: integer('option_index'),
    textAnswer: text('text_answer'),
    authorName: varchar('author_name', { length: 80 }),
    isAnonymous: boolean('is_anonymous').notNull().default(true),
    deviceHash: varchar('device_hash', { length: 128 }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('poll_responses_poll_device_uidx').on(table.pollId, table.deviceHash),
    index('poll_responses_poll_option_idx').on(table.pollId, table.optionIndex),
  ],
);

export const sessionPresence = pgTable(
  'session_presence',
  {
    sessionId: uuid('session_id')
      .notNull()
      .references(() => sessions.id, { onDelete: 'cascade' }),
    deviceHash: varchar('device_hash', { length: 128 }).notNull(),
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('session_presence_session_device_uidx').on(table.sessionId, table.deviceHash),
    index('session_presence_session_seen_idx').on(table.sessionId, table.lastSeenAt),
  ],
);
