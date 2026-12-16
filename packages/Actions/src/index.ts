export * from './generated/action_subclasses.js';
export { CreateMotionVoteAction } from './custom/CreateMotionVoteAction.js';
export { SyncMotionResultsAction } from './custom/SyncMotionResultsAction.js';
export { HandoffMeetingNoteToMinuteAction } from './custom/HandoffMeetingNoteToMinuteAction.js';

import { CreateMotionVoteAction } from './custom/CreateMotionVoteAction.js';
import { SyncMotionResultsAction } from './custom/SyncMotionResultsAction.js';
import { HandoffMeetingNoteToMinuteAction } from './custom/HandoffMeetingNoteToMinuteAction.js';

/** Tree-shaking anchor retaining all custom Committees actions in ClassFactory. */
export function LoadCommitteesActions(): void {
    void CreateMotionVoteAction;
    void SyncMotionResultsAction;
    void HandoffMeetingNoteToMinuteAction;
}
