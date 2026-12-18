export type SessionStatus = 'active' | 'ended';
export type QuestionStatus = 'pending' | 'approved' | 'answered' | 'hidden';
export type QuestionSort = 'top' | 'newest';
export type PollType = 'mcq' | 'text';

export interface SessionSettings {
  requireApproval: boolean;
  allowAnonymous: boolean;
  slowModeSeconds: number;
  locked: boolean;
  profanityFilter: boolean;
}

export interface Session {
  id: string;
  roomCode: string;
  meetingId: string | null;
  title: string;
  settings: SessionSettings;
  status: SessionStatus;
  createdAt: string;
  endedAt: string | null;
}

export interface LiveMetrics {
  connectedStudents: number;
  totalQuestions: number;
  pendingCount: number;
  approvedCount: number;
  answeredCount: number;
  hiddenCount: number;
  answerRatePercent: number;
  avgResponseLatencySeconds: number | null;
}

export interface Question {
  id: string;
  sessionId: string;
  content: string;
  authorName: string | null;
  isAnonymous: boolean;
  status: QuestionStatus;
  upvoteCount: number;
  isPinned: boolean;
  flaggedReason: string | null;
  answeredAt: string | null;
  createdAt: string;
  hasUpvoted?: boolean;
}

export interface PollOptionStat {
  index: number;
  label: string;
  votes: number;
  percentage: number;
}

export interface PollTextAnswer {
  id: string;
  text: string;
  authorName: string | null;
  isAnonymous: boolean;
  createdAt: string;
}

export interface Poll {
  id: string;
  sessionId: string;
  type: PollType;
  question: string;
  options: PollOptionStat[];
  textAnswers: PollTextAnswer[];
  totalResponses: number;
  isActive: boolean;
  createdAt: string;
  closedAt: string | null;
  hasResponded?: boolean;
  myOptionIndex?: number | null;
}
