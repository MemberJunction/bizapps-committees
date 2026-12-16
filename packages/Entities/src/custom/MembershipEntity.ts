import {
    BaseEntity,
    IEntityDataProvider,
    IMetadataProvider,
    IRunViewProvider,
    Metadata,
    ValidationResult,
    ValidationErrorInfo,
    ValidationErrorType,
    RunView,
} from '@memberjunction/core';
import { RegisterClass } from '@memberjunction/global';
import { mjBizAppsCommitteesMembershipEntity } from '../generated/entity_subclasses';

// Strict UUID shape. Local on purpose: the UUID_RE in CommitteeAuthorization.ts and the
// GUID_PATTERN in MinutesService.ts are non-exported consts in server-only packages, and this
// shared Entities package must not import from them.
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isMetadataProvider(
    provider: IEntityDataProvider | null | undefined
): provider is IEntityDataProvider & IMetadataProvider {
    return provider != null && 'Entities' in provider && 'GetEntityObject' in provider;
}

function isRunViewProvider(
    provider: IEntityDataProvider | null | undefined
): provider is IEntityDataProvider & IRunViewProvider {
    return provider != null && 'RunView' in provider && typeof provider.RunView === 'function';
}

/**
 * Custom Membership entity with business rule validation:
 * - No duplicate active memberships (same person + same term)
 * - End date must be after start date
 * - Status='Active' requires a Role to be assigned
 * - Auto-sets EndDate when Status changes to 'Ended'
 *
 * Registered with auto-incremented priority above the generated class.
 */
@RegisterClass(BaseEntity, 'Committees: Memberships')
export class MembershipEntityCustom extends mjBizAppsCommitteesMembershipEntity {

    override get Status(): mjBizAppsCommitteesMembershipEntity['Status'] {
        return super.Status;
    }

    override set Status(value: mjBizAppsCommitteesMembershipEntity['Status']) {
        super.Status = value;
        if (value === 'Ended' && !this.EndDate) {
            this.EndDate = new Date();
        }
    }

    public override Validate(): ValidationResult {
        const result = super.Validate();

        this.ValidateEndDateAfterStartDate(result);
        this.ValidateRoleRequiredForActive(result);

        result.Success = result.Success && (result.Errors.length === 0);
        return result;
    }

    public override async ValidateAsync(): Promise<ValidationResult> {
        const result = await super.ValidateAsync();

        await this.ValidateNoDuplicateActiveMembership(result);

        result.Success = result.Success && (result.Errors.length === 0);
        return result;
    }

    /**
     * Validates that EndDate, if provided, is after StartDate.
     */
    private ValidateEndDateAfterStartDate(result: ValidationResult): void {
        if (this.EndDate && this.StartDate && this.EndDate < this.StartDate) {
            result.Errors.push(new ValidationErrorInfo(
                'EndDate',
                'End date must be after start date.',
                this.EndDate,
                ValidationErrorType.Failure
            ));
        }
    }

    /**
     * Validates that Active memberships always have a Role assigned.
     */
    private ValidateRoleRequiredForActive(result: ValidationResult): void {
        if (this.Status === 'Active' && !this.RoleID) {
            result.Errors.push(new ValidationErrorInfo(
                'RoleID',
                'A role must be assigned before setting membership to Active.',
                this.RoleID,
                ValidationErrorType.Failure
            ));
        }
    }

    /**
     * Validates that no other Active membership exists for the same person + term.
     */
    private async ValidateNoDuplicateActiveMembership(result: ValidationResult): Promise<void> {
        if (this.Status !== 'Active' || !this.PersonID || !this.TermID) {
            return;
        }

        if (!this.ValidateDuplicateCheckIDs(result)) {
            return;
        }

        const rv = this.resolveRunView();
        const selfExclusion = this.ID ? ` AND ID<>'${this.ID}'` : '';
        const dupeCheck = await rv.RunView<mjBizAppsCommitteesMembershipEntity>({
            EntityName: 'Committees: Memberships',
            ExtraFilter: `PersonID='${this.PersonID}' AND TermID='${this.TermID}' AND Status='Active'${selfExclusion}`,
            ResultType: 'simple',
        }, this.ContextCurrentUser);

        if (dupeCheck.Success && dupeCheck.Results.length > 0) {
            result.Errors.push(new ValidationErrorInfo(
                'PersonID',
                'This person already has an active membership for the selected term.',
                this.PersonID,
                ValidationErrorType.Failure
            ));
        }
    }

    private resolveRunView(): RunView {
        if (isMetadataProvider(this.ProviderToUse)) {
            return RunView.FromMetadataProvider(this.ProviderToUse);
        }
        if (isRunViewProvider(this.ProviderToUse)) {
            return new RunView(this.ProviderToUse);
        }
        return RunView.FromMetadataProvider(Metadata.Provider);
    }

    /**
     * Guards the values interpolated into the duplicate-check ExtraFilter: PersonID and
     * TermID must be well-formed UUIDs, and ID must be one when present. Pushes a
     * validation error per invalid value and returns false if any failed.
     */
    private ValidateDuplicateCheckIDs(result: ValidationResult): boolean {
        const invalid: Array<{ field: string; value: string }> = [];
        if (!UUID_RE.test(this.PersonID)) invalid.push({ field: 'PersonID', value: this.PersonID });
        if (!UUID_RE.test(this.TermID)) invalid.push({ field: 'TermID', value: this.TermID });
        if (this.ID && !UUID_RE.test(this.ID)) invalid.push({ field: 'ID', value: this.ID });
        for (const { field, value } of invalid) {
            result.Errors.push(new ValidationErrorInfo(
                field,
                `${field} must be a valid UUID.`,
                value,
                ValidationErrorType.Failure
            ));
        }
        return invalid.length === 0;
    }
}

export function LoadCustomMembershipEntity(): void {}
