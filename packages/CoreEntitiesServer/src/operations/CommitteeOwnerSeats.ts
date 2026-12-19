/**
 * Committees whose creator Collaboration will not seat as their owner.
 *
 * Collaboration gives a seat on the Team band of an organization's space (the owner seat is one) only to someone
 * who belongs to the organization, unless the system user writes the seat; and on a space nobody is seated on,
 * only its owner may write the first seat. So a creator who may create a committee for an organization without
 * belonging to it (Committees staff work across organizations) cannot own it themself, and a committee without
 * an owner cannot be given a term, a sub-committee or a member, or be edited.
 *
 * For that creator the system user creates and owns the committee, as it does in `Committees.CreateCommittee`,
 * and then seats the creator as an owner. A sub-committee is created the same way when its parent is one the
 * system user owns; under a parent it does not own, Collaboration refuses the save with its own reason.
 */
import { type BaseEntity, type IMetadataProvider, type UserInfo } from '@memberjunction/core';
import { IsValidUUID, UUIDsEqual } from '@memberjunction/global';
import { CollaborationEngine, SpaceOrganizationAccess } from '@mj-biz-apps/collaboration-core-entities-server';
import type { mjBizAppsCollaborationSpaceMemberEntity } from '@mj-biz-apps/collaboration-entities';
import type { CommitteeEntityCustom } from '@mj-biz-apps/committees-entities';
import { CommitteeOperationSupport } from './CommitteeOperationSupport.js';

const COMMITTEES_ENTITY = 'Committees: Committees';
const SPACE_MEMBERS_ENTITY = 'MJ_BizApps_Collaboration: Space Members';
/** Never copied to the committee the system user saves: it owns the committee, and the key is the new row's own. */
const NOT_COPIED: readonly string[] = ['ID', 'OwnerID'];

interface IDRow { ID: string; }
interface OrganizationRow { OrganizationID: string | null; }

export class CommitteeOwnerSeats {
    /**
     * The organization a new committee will belong to: the one it names, else its parent's. Null when it has
     * neither, and then Collaboration's organization rules do not apply to it.
     */
    public static async OrganizationOfNew(organizationID: string | null, parentID: string | null, provider: IMetadataProvider): Promise<string | null> {
        if (organizationID != null && IsValidUUID(organizationID)) return organizationID;
        if (parentID == null || !IsValidUUID(parentID)) return null;
        const [parents] = await CommitteeOperationSupport.Read<OrganizationRow>([{
            EntityName: COMMITTEES_ENTITY, ExtraFilter: `ID = '${parentID}'`, Fields: ['OrganizationID'], MaxRows: 1, ResultType: 'simple',
        }], provider, CommitteeOperationSupport.SystemUser(), 'parent committee');
        return parents[0]?.OrganizationID ?? null;
    }

    /**
     * True when Collaboration lets `user` create a committee for the organization but would refuse them its
     * owner seat: they may act for the organization and do not belong to it.
     */
    public static async CreatorNeedsSystemOwner(organizationID: string, user: UserInfo, provider: IMetadataProvider): Promise<boolean> {
        const access = SpaceOrganizationAccess.Current;
        if (await access.MayHoldTeamSeat(organizationID, user.ID, user, provider)) return false;
        return access.MayActForOrganization(organizationID, user, provider);
    }

    /**
     * Saves a new committee with `source`'s values as the system user and seats `creator` as an owner, in one
     * transaction. Returns the committee's ID; a refused save or seat throws with its reason and nothing is kept.
     */
    public static async CreateOwnedBySystem(source: CommitteeEntityCustom, creator: UserInfo, provider: IMetadataProvider): Promise<string> {
        return CommitteeOperationSupport.InTransaction(provider, async () => {
            const system = CommitteeOperationSupport.SystemUser();
            const committee = await CommitteeOperationSupport.NewRecord<CommitteeEntityCustom>(provider, COMMITTEES_ENTITY, system);
            for (const field of source.Fields) {
                if (CommitteeOwnerSeats.wasSet(source, field.Name) && !NOT_COPIED.includes(field.Name)) committee.Set(field.Name, source.Get(field.Name));
            }
            await CommitteeOperationSupport.Save(committee);
            await CommitteeOwnerSeats.Seat(committee.ID, creator.ID, provider);
            return committee.ID;
        });
    }

    /**
     * True when the field was given a value since the record was started: on the committee's own row, or on the
     * space row a committee extends. A new record's field is not Dirty after its first value, so that cannot be asked.
     */
    private static wasSet(source: BaseEntity, name: string): boolean {
        return source.GetFieldByName(name)?.NeverSet === false || source.ISAParentEntity?.GetFieldByName(name)?.NeverSet === false;
    }

    /**
     * Gives `userID` an Active owner seat on the committee. The system user writes the seat, which Collaboration
     * allows it for a committee it is seated on; a seat the user already holds is left alone.
     */
    public static async Seat(committeeID: string, userID: string, provider: IMetadataProvider): Promise<void> {
        const system = CommitteeOperationSupport.SystemUser();
        if (UUIDsEqual(userID, system.ID)) return;
        if (!IsValidUUID(committeeID) || !IsValidUUID(userID)) throw new Error('The committee\'s creator cannot be seated: an ID is not valid.');
        await CollaborationEngine.Instance.EnsureLoaded(system, provider);
        const ownerRole = CollaborationEngine.Instance.SpaceRoleTypeByCode('owner');
        if (ownerRole == null) throw new Error('The committee\'s creator cannot be seated: Collaboration has no owner role.');
        const [seats] = await CommitteeOperationSupport.Read<IDRow>([{
            EntityName: SPACE_MEMBERS_ENTITY, ExtraFilter: `SpaceID = '${committeeID}' AND UserID = '${userID}' AND Status = 'Active'`,
            Fields: ['ID'], MaxRows: 1, ResultType: 'simple',
        }], provider, system, 'committee seats');
        if (seats.length > 0) return;
        const seat = await CommitteeOperationSupport.NewRecord<mjBizAppsCollaborationSpaceMemberEntity>(provider, SPACE_MEMBERS_ENTITY, system);
        seat.SpaceID = committeeID;
        seat.UserID = userID;
        seat.SpaceRoleTypeID = ownerRole.ID;
        seat.Band = 'Team';
        seat.Status = 'Active';
        await CommitteeOperationSupport.Save(seat);
    }
}
