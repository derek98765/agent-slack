export type SessionLessonArea = 'general' | 'design' | 'qa' | 'others';

export interface SessionLessonTarget {
  kind: 'agent_notes' | 'agent_instructions' | 'team_notes';
  label: string;
  files: string[];
}

export interface SessionLesson {
  id: string;
  area: SessionLessonArea;
  text: string;
  reason: string;
  target: SessionLessonTarget;
  sourceMessageIds: string[];
}

export interface SessionReviewBlock {
  type: 'session_review';
  conversationId: string;
  conversationTitle: string;
  status: 'pending' | 'completed';
  lessons: SessionLesson[];
  appliedLessonIds: string[];
}

export interface SessionReviewState {
  status: 'unavailable' | 'eligible' | 'running' | 'reviewed' | 'failed';
  conversationId?: string;
  messageId?: string;
  error?: string;
}

export function sessionReviewOf(message: { blocks: ReadonlyArray<{ type: string }> }): SessionReviewBlock | undefined {
  return message.blocks.find((block): block is SessionReviewBlock => block.type === 'session_review');
}
