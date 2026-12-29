export const E_COMMITTEE = 'Committees: Committees';
export const E_TYPE = 'Committees: Types';
export const E_ROLE = 'Committees: Roles';
export const E_TERM = 'Committees: Terms';
export const E_MEMBERSHIP = 'Committees: Memberships';
export const E_MEETING_GOVERNANCE = 'Committees: Meeting Governances';
export const E_MOTION = 'Committees: Motions';
export const E_MINUTE = 'Committees: Minutes';
export const E_ARTIFACT = 'Committees: Artifacts';
export const E_ARTIFACT_TYPE = 'Committees: Artifact Types';
export const E_COMMENT = 'Committees: Comments';

export const E_TASK_MEETING = 'MJ_BizApps_Tasks: Meetings';
export const E_TASK_MEETING_LINK = 'MJ_BizApps_Tasks: Meeting Links';
export const E_TASK_AGENDA_ITEM = 'MJ_BizApps_Tasks: Meeting Agenda Items';
export const E_TASK_AGENDA_ITEM_TYPE = 'MJ_BizApps_Tasks: Meeting Agenda Item Types';
export const E_TASK_ATTENDEE = 'MJ_BizApps_Tasks: Meeting Attendees';
export const E_TASK_MEETING_NOTE = 'MJ_BizApps_Tasks: Meeting Notes';

export const E_SPACE = 'MJ_BizApps_Collaboration: Spaces';
export const E_SPACE_TYPE = 'MJ_BizApps_Collaboration: Space Types';
export const E_SPACE_MEMBER = 'MJ_BizApps_Collaboration: Space Members';
export const E_SPACE_ROLE_TYPE = 'MJ_BizApps_Collaboration: Space Role Types';
export const E_SPACE_ITEM = 'MJ_BizApps_Collaboration: Space Items';

export const E_VOTING_ELECTION = 'MJ_BizApps_Voting: Elections';
export const E_VOTING_CONTEST = 'MJ_BizApps_Voting: Contests';
export const E_VOTING_CONTEST_OPTION = 'MJ_BizApps_Voting: Contest Options';
export const E_VOTING_ELIGIBLE_VOTER = 'MJ_BizApps_Voting: Eligible Voters';

export const E_MJ_ARTIFACT = 'MJ: Artifacts';
export const E_MJ_ARTIFACT_VERSION = 'MJ: Artifact Versions';
export const E_MJ_ARTIFACT_TYPE = 'MJ: Artifact Types';
export const E_MJ_ENTITY = 'MJ: Entities';
export const E_MJ_AI_SKILL = 'MJ: AI Skills';
export const E_MJ_USER_APP = 'MJ: User Applications';
export const E_MJ_APPLICATION = 'MJ: Applications';
export const E_PERSON = 'MJ_BizApps_Common: People';
export const E_ORGANIZATION = 'MJ_BizApps_Common: Organizations';
export const E_RELATIONSHIP = 'MJ_BizApps_Common: Relationships';
export const E_RELATIONSHIP_TYPE = 'MJ_BizApps_Common: Relationship Types';
export const E_USER = 'MJ: Users';
export const E_USER_ROLE = 'MJ: User Roles';
export const E_MJ_ROLE = 'MJ: Roles';

export const COMMITTEES_ENTITY_ID = 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE';
export const SPACE_ITEMS_ENTITY_NAME = E_SPACE_ITEM;

export const WORLD_MARK = 'COM-WORLD';

/**
 * Deterministic CC0 avatars (DiceBear lorelei, Lisa Wischofsky / CC0 1.0).
 * Official HTTP API is MIT. These are generated illustrations, not scraped photographs.
 */
export function WorldAvatarURL(email: string): string {
    return `https://api.dicebear.com/9.x/lorelei/png?seed=${encodeURIComponent(email)}&size=256`;
}
