---
"@mj-biz-apps/committees-ng": patch
---

Replace `@angular/router` (`Router` / `ActivatedRoute`) usage in L3 Explorer components and `CommitteeSpaceDataService` with `NavigationService` (`SwitchToApp` / `OpenNavItemByName`) and `BaseResourceComponent` (`GetQueryParams` / `OnQueryParamsChanged` / `UpdateQueryParams` / `Data.Configuration`), and remove the unused `@angular/router` peer dependency for full Tab Tear-Off, OS Back/Forward, and Desktop/Electron shell compatibility.
