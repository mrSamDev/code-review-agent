import type { Queue } from "bullmq";

export interface QueueContext {
  queue: {
    review: Queue;
    feedback: Queue;
    consolidation: Queue;
  };
}

export function createQueueContext(
  reviewQueue: Queue,
  feedbackQueue: Queue,
  consolidationQueue: Queue
): QueueContext {
  return {
    queue: {
      review: reviewQueue,
      feedback: feedbackQueue,
      consolidation: consolidationQueue,
    },
  };
}
