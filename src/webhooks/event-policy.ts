export const TRIGGER_EVENTS = new Set([
  "pullrequest:created",
  "pullrequest:updated",
  "pull_request.opened",
  "pull_request.synchronize",
  "pull_request.reopened",
  "pull_request.ready_for_review",
]);

export const OUTCOME_EVENTS = new Set([
  "pullrequest:comment_created",
  "pullrequest:comment_resolved",
  "pullrequest:comment_deleted",
  "pull_request_review_comment.created",
  "pull_request_review_comment.deleted",
  "issue_comment.created",
]);

export function shouldTriggerReview(eventKey: string): boolean {
  return TRIGGER_EVENTS.has(eventKey);
}

export function isOutcomeEvent(eventKey: string): boolean {
  return OUTCOME_EVENTS.has(eventKey);
}
