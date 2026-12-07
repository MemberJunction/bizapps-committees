import { Component } from '@angular/core';
import { mjBizAppsCommitteesMeetingGovernanceEntity } from '@mj-biz-apps/committees-entities';
import { RegisterClass } from '@memberjunction/global';
import { BaseFormComponent } from '@memberjunction/ng-base-forms';

@RegisterClass(BaseFormComponent, 'Committees: Meeting Governances') // Tell MemberJunction about this class
@Component({
    standalone: false,
    selector: 'gen-mjbizappscommitteesmeetinggovernance-form',
    templateUrl: './mjbizappscommitteesmeetinggovernance.form.component.html'
})
export class mjBizAppsCommitteesMeetingGovernanceFormComponent extends BaseFormComponent {
    public record!: mjBizAppsCommitteesMeetingGovernanceEntity;

    override async ngOnInit() {
        await super.ngOnInit();
        this.initSections([
            { sectionKey: 'details', sectionName: 'Details', isExpanded: true }
        ]);
    }
}

