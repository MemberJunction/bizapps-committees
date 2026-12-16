import '@angular/compiler';
import { ChangeDetectorRef, Injector, runInInjectionContext } from '@angular/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
    EntityInfo,
    EntityUserPermissionInfo,
    UserInfo,
    type IMetadataProvider,
} from '@memberjunction/core';
import { UserInfoEngine } from '@memberjunction/core-entities';

const H = vi.hoisted(() => ({
    logError: vi.fn(),
}));

vi.mock('@memberjunction/core', async (importOriginal) => {
    const actual = await importOriginal<typeof import('@memberjunction/core')>();
    return {
        ...actual,
        LogError: H.logError,
    };
});

import {
    BaseCommitteesWidgetComponent,
    CanReadWidgetEntity,
    ENTITY_MOTIONS,
    type CommitteesWidgetSettingsSchema,
} from '../committees-widget-shared';

const USER_UUID = '11111111-1111-4111-8111-111111111111';
const COMMITTEE_UUID = '44444444-4444-4444-8444-444444444444';

interface ProviderStubOptions {
    readonly omitCurrentUser?: boolean;
    readonly missingEntity?: boolean;
    readonly nonFunctionGetUserPermisions?: boolean;
    readonly nullishPermissionResult?: boolean;
    readonly canRead?: boolean;
}

function createTypedProvider(options?: ProviderStubOptions): IMetadataProvider {
    const user: UserInfo | undefined = options?.omitCurrentUser
        ? undefined
        : new UserInfo(undefined, { ID: USER_UUID, Name: 'Committee Member', IsActive: true });

    const stub: Pick<IMetadataProvider, 'CurrentUser' | 'EntityByName'> = {
        CurrentUser: user as UserInfo,
        EntityByName: (name: string): EntityInfo | undefined => {
            if (options?.missingEntity) {
                return undefined;
            }
            const entity = new EntityInfo({ Name: name });
            if (options?.nonFunctionGetUserPermisions) {
                Object.defineProperty(entity, 'GetUserPermisions', {
                    value: 'not-a-function',
                    configurable: true,
                });
                return entity;
            }
            if (options?.nullishPermissionResult) {
                Object.defineProperty(entity, 'GetUserPermisions', {
                    value: (): EntityUserPermissionInfo | undefined => undefined,
                    configurable: true,
                });
                return entity;
            }
            entity.GetUserPermisions = (currentUser: UserInfo): EntityUserPermissionInfo => {
                const perm = new EntityUserPermissionInfo();
                perm.ID = name;
                perm.Entity = entity;
                perm.User = currentUser;
                perm.CanCreate = false;
                perm.CanRead = options?.canRead === true;
                perm.CanUpdate = false;
                perm.CanDelete = false;
                return perm;
            };
            return entity;
        },
    };
    return stub as IMetadataProvider;
}

class TestCommitteesWidgetComponent extends BaseCommitteesWidgetComponent {
    protected override get widgetClassKey(): string {
        return 'TestCommitteesWidget';
    }

    protected override get defaultSettingsSchema(): CommitteesWidgetSettingsSchema {
        return {
            type: 'object',
            title: 'Test Widget Settings',
            properties: {},
            additionalProperties: false,
        };
    }

    public async loadContent(): Promise<void> {
        // No-op stub for testing BaseCommitteesWidgetComponent settings resolution.
    }
}

function createTestWidget(): TestCommitteesWidgetComponent {
    const injector = Injector.create({
        providers: [
            {
                provide: ChangeDetectorRef,
                useValue: {
                    detectChanges: vi.fn(),
                    markForCheck: vi.fn(),
                    detach: vi.fn(),
                    reattach: vi.fn(),
                    checkNoChanges: vi.fn(),
                },
            },
        ],
    });
    return runInInjectionContext(
        injector,
        () => new TestCommitteesWidgetComponent(injector.get(ChangeDetectorRef)),
    );
}

describe('committees-widget-shared hardening', () => {
    beforeEach(() => {
        H.logError.mockReset();
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    describe('CanReadWidgetEntity', () => {
        it('returns false when provider.CurrentUser is missing or provider is nullish', () => {
            expect(CanReadWidgetEntity(null, ENTITY_MOTIONS)).toBe(false);
            expect(CanReadWidgetEntity(undefined, ENTITY_MOTIONS)).toBe(false);

            const providerWithoutUser = createTypedProvider({ omitCurrentUser: true, canRead: true });
            expect(CanReadWidgetEntity(providerWithoutUser, ENTITY_MOTIONS)).toBe(false);
        });

        it('returns false when GetUserPermisions is not a function or entity metadata is missing', () => {
            const missingEntityProvider = createTypedProvider({ missingEntity: true, canRead: true });
            expect(CanReadWidgetEntity(missingEntityProvider, ENTITY_MOTIONS)).toBe(false);

            const nonFnProvider = createTypedProvider({ nonFunctionGetUserPermisions: true });
            expect(CanReadWidgetEntity(nonFnProvider, ENTITY_MOTIONS)).toBe(false);
        });

        it('returns false when GetUserPermisions(user) returns CanRead false or nullish', () => {
            const deniedProvider = createTypedProvider({ canRead: false });
            expect(CanReadWidgetEntity(deniedProvider, ENTITY_MOTIONS)).toBe(false);

            const nullishPermProvider = createTypedProvider({ nullishPermissionResult: true });
            expect(CanReadWidgetEntity(nullishPermProvider, ENTITY_MOTIONS)).toBe(false);
        });

        it('returns true only when GetUserPermisions(user).CanRead === true', () => {
            const allowedProvider = createTypedProvider({ canRead: true });
            expect(CanReadWidgetEntity(allowedProvider, ENTITY_MOTIONS)).toBe(true);
        });
    });

    describe('BaseCommitteesWidgetComponent.readUserInfoEngineSettings', () => {
        it('logs via LogError with operation and UserStateScope key and returns {} on malformed JSON', () => {
            const scopeKey = 'committees.widget.open-motions.test';
            const getSettingSpy = vi
                .spyOn(UserInfoEngine.Instance, 'GetSetting')
                .mockReturnValue('{malformed-json');

            const widget = createTestWidget();
            widget.UserStateScope = scopeKey;

            const result = widget.userSettings;

            expect(getSettingSpy).toHaveBeenCalledWith(scopeKey);
            expect(result).toEqual({});
            expect(H.logError).toHaveBeenCalledTimes(1);
            const [message, logToFileName, errorArg] = H.logError.mock.calls[0] ?? [];
            expect(String(message)).toContain('readUserInfoEngineSettings');
            expect(String(message)).toContain(scopeKey);
            expect(logToFileName).toBeUndefined();
            expect(errorArg).toBeInstanceOf(Error);
        });

        it('returns parsed settings and does not call LogError on valid JSON', () => {
            const scopeKey = 'committees.widget.upcoming-meetings.test';
            const getSettingSpy = vi
                .spyOn(UserInfoEngine.Instance, 'GetSetting')
                .mockReturnValue(JSON.stringify({ maxItems: 10, committeeId: COMMITTEE_UUID }));

            const widget = createTestWidget();
            widget.UserStateScope = scopeKey;

            const result = widget.userSettings;

            expect(getSettingSpy).toHaveBeenCalledWith(scopeKey);
            expect(result).toEqual({ maxItems: 10, committeeId: COMMITTEE_UUID });
            expect(H.logError).not.toHaveBeenCalled();
        });
    });
});
