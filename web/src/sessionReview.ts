import type { SessionReviewState } from 'shared';
import { api } from './api.ts';
import { errText, tell } from './dialog.tsx';
import { useMenu } from './menu.tsx';

export const canStartReview = (state: SessionReviewState | null) => state?.status === 'eligible' || state?.status === 'failed';

export async function reviewState(conversationId: string): Promise<SessionReviewState | null> {
  try { return await api.sessionReview(conversationId); }
  catch { return null; }
}

/** A review proposes lessons in the Chief of Staff's chat. Saving each lesson requires a later decision there. */
export async function learnFromSession(conversationId: string): Promise<void> {
  try {
    const state = await api.sessionReview(conversationId);
    const response = canStartReview(state) ? await api.startSessionReview(conversationId) : state;
    switch (response.status) {
      case 'unavailable': useMenu.getState().showToast('There are no agent replies to review yet'); break;
      case 'reviewed': useMenu.getState().showToast('This session has already been reviewed'); break;
      case 'running': useMenu.getState().showToast('The Chief of Staff will post the session review in its direct chat'); break;
      case 'failed': void tell(response.error ?? 'Try again from the conversation menu.', 'Could not review this session'); break;
    }
  } catch (error) { void tell(errText(error), 'Could not review this session'); }
}

/** The archive succeeded. A failed review request never rolls it back. */
export async function queueSessionReviews(conversationIds: string[]): Promise<void> {
  if (!conversationIds.length) return;
  const requests = await Promise.allSettled(conversationIds.map((id) => api.startSessionReview(id)));
  const failed = requests.filter((request) => request.status === 'rejected' || request.value.status === 'failed' || request.value.status === 'unavailable').length;
  if (failed) useMenu.getState().showToast(`Could not start ${failed === 1 ? 'the session review' : `${failed} session reviews`}. Try again from the channel menu.`);
}
