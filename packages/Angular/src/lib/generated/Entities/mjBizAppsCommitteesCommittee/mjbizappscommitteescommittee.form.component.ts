import { Component } from '@angular/core';
import { mjBizAppsCommitteesCommitteeEntity } from '@mj-biz-apps/committees-entities';
import { RegisterClass } from '@memberjunction/global';
import { BaseFormComponent } from '@memberjunction/ng-base-forms';
import {  } from "@memberjunction/ng-entity-viewer"

@RegisterClass(BaseFormComponent, 'Committees: Committees') // Tell MemberJunction about this class
@Component({
    standalone: false,
    selector: 'gen-mjbizappscommitteescommittee-form',
    templateUrl: './mjbizappscommitteescommittee.form.component.html'
})
export class mjBizAppsCommitteesCommitteeFormComponent extends BaseFormComponent {
    public record!: mjBizAppsCommitteesCommitteeEntity;

    override async ngOnInit() {
        await super.ngOnInit();
        this.initSections([
            { sectionKey: 'committeeInformation', sectionName: 'Committee Information', isExpanded: true },
            { sectionKey: 'spaceDetails', sectionName: 'Space Details', isExpanded: true },
            { sectionKey: 'systemMetadata', sectionName: 'System Metadata', isExpanded: false },
            { sectionKey: 'committeesComments', sectionName: 'Comments', isExpanded: false },
            { sectionKey: 'committeesMotions', sectionName: 'Motions', isExpanded: false },
            { sectionKey: 'committeesMeetingGovernances', sectionName: 'Meeting Governances', isExpanded: false },
            { sectionKey: 'committeesArtifacts', sectionName: 'Artifacts', isExpanded: false }
        ]);
    }
}

