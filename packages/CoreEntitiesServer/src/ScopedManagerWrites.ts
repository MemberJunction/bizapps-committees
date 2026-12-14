/**
 * What the server-side entity classes share when they apply the operations' rules to a row saved directly.
 *
 * The rules bind a caller whose standing comes from the `Committees Organization Manager` role: one who holds
 * it and is neither the system user (the operations write as the system user, after their own checks) nor
 * Committees staff. Every other caller is decided by their own roles' permissions and row filters.
 */
import type { BaseEntity, IMetadataProvider, UserInfo } from '@memberjunction/core';
import { UUIDsEqual } from '@memberjunction/global';
import { CommitteeOperationSupport } from './operations/CommitteeOperationSupport.js';
import { CommitteeOrganizationAccess } from './operations/CommitteeOrganizationAccess.js';

export class ScopedManagerWrites {
    /** True when the operations' rules bind `user` on a direct save. */
    public static async Binds(user: UserInfo, provider: IMetadataProvider): Promise<boolean> {
        if (UUIDsEqual(user.ID, CommitteeOperationSupport.SystemUser().ID)) return false;
        if (!CommitteeOrganizationAccess.HoldsRole(user, CommitteeOrganizationAccess.OrganizationManagerRoleName)) return false;
        return !(await CommitteeOrganizationAccess.Current.IsCommitteesStaff(user, provider));
    }

    /** The provider `entity` was loaded through, when it can read metadata and views. */
    public static ProviderOf(entity: BaseEntity): IMetadataProvider | null {
        const provider = entity.ProviderToUse;
        return provider != null && 'EntityByName' in provider && 'GetEntityObject' in provider ? (provider as typeof provider & IMetadataProvider) : null;
    }

    /** True when the field named `name` changed, on the row itself or on the parent row it extends. */
    public static Changed(entity: BaseEntity, name: string): boolean {
        return entity.GetFieldByName(name)?.Dirty === true || entity.ISAParentEntity?.GetFieldByName(name)?.Dirty === true;
    }

    /**
     * Runs a rule and turns a failed read into a refusal that starts with `unreadable`: a rule that cannot
     * be checked is not passed.
     */
    public static async FailClosed(rule: () => Promise<string | null>, unreadable: string): Promise<string | null> {
        try {
            return await rule();
        } catch (error) {
            const detail = error instanceof Error ? error.message : String(error);
            return `${unreadable} (${detail})`;
        }
    }
}
