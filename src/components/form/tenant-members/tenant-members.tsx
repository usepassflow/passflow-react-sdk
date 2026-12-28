import { type FC, useContext, useEffect, useState } from 'react';
import { TenantMembersView } from '@/components/ui';
import { NavigationContext } from '@/context';
import { withHydration } from '@/hocs/with-hydration';
import { useMembership } from '@/hooks/use-membership';
import { usePassflow } from '@/hooks/use-passflow';
import { useTenantMembers } from '@/hooks/use-tenant-members';
import { useUser } from '@/hooks/use-user';
import { copyToClipboard } from '@/utils/copy-to-clipboard';
import { PageFrame, useSettingsSettled } from '../page-frame';
import { tenantMembersLoadingMessage, tenantMembersTitle, tenantMembersWords } from './labels';
import { defaultInvitationUrl, type TenantMembersScreenInput, tenantMembersScreen } from './screen';

export type TenantMembersProps = {
  /**
   * The tenant whose members are shown. Default: the tenant of the user, when there is exactly one. A user of several
   * needs it: nothing in the sign-in says which one your app is showing.
   */
  tenantId?: string;
  /** The heading. Defaults to "Members". */
  title?: string;
  /**
   * The address of your app's invitation page: in full with its `https://`, or a path of this origin such as
   * `/invitation`. An address that cannot be read is logged, and the link is the server's. A copied link opens it with
   * `invite_token` in the query, or in the query inside the hash when the address has a hash route (`#/invitation`).
   * Defaults to the invitation screen in the provider's `screens`, else to the link the server gives.
   */
  invitationUrl?: string;
};

/** `framed`: the card is a whole page, which says something where the card alone draws nothing. */
type CardProps = TenantMembersProps & { framed?: boolean };

const Members: FC<CardProps & { tenantId: string; userId: string | undefined }> = ({
  tenantId,
  title = tenantMembersTitle,
  invitationUrl,
  framed,
  userId,
}) => {
  const members = useTenantMembers(tenantId);
  const { gate } = useContext(NavigationContext);
  const [copyResult, setCopyResult] = useState<TenantMembersScreenInput['copyResult']>(null);
  const [hasRead, setHasRead] = useState(false);
  // Only an answer tells whether this user may manage the members: a card shown before it could flash.
  const isRefused = members.phase.kind === 'refused';
  if (!hasRead && !isRefused && members.phase.kind !== 'loading') setHasRead(true);
  if (!framed && (!hasRead || isRefused)) return null;

  return (
    <TenantMembersView
      framed={framed}
      title={title}
      state={tenantMembersScreen({
        members,
        userId,
        invitationUrl: invitationUrl ?? defaultInvitationUrl(gate, window.location.origin),
        // The app's own invitation page decides by itself where the person ends.
        invitationCallback: invitationUrl ? undefined : gate?.invitationCallback,
        copyResult,
        onCopy: (link, answer) => void copyToClipboard(link).then((ok) => setCopyResult({ answer, ok })),
      })}
    />
  );
};

/**
 * The only tenant of the user, asked of the server: a sign-in without the tenant scopes names none. Undefined until the
 * answer. It has no `tenantId` when there is not exactly one, or when the question failed.
 */
const useAskedTenant = (userId: string | undefined, isNeeded: boolean) => {
  const passflow = usePassflow();
  const [answer, setAnswer] = useState<{ userId: string; tenantId?: string; hasFailed?: boolean }>();
  useEffect(() => {
    if (!userId || !isNeeded) return;
    let isLeft = false;
    const settle = (result: { tenantId?: string; hasFailed?: boolean }, problem: string) => {
      if (isLeft) return;
      if (!result.tenantId) console.error(`TenantMembers: ${problem} Pass the one to show as tenantId.`);
      setAnswer({ userId, ...result });
    };
    passflow.tenant.getUserTenantMembership().then(
      (tenants) => {
        const ids = Object.keys(tenants ?? {});
        settle({ tenantId: ids.length === 1 ? ids[0] : undefined }, 'the user has no tenant, or several.');
      },
      () => settle({ hasFailed: true }, "the user's tenants could not be read."),
    );
    return () => {
      isLeft = true;
    };
  }, [passflow, userId, isNeeded]);
  return isNeeded && answer?.userId === userId ? answer : undefined;
};

const Card: FC<CardProps> = ({ tenantId: given, title = tenantMembersTitle, invitationUrl, framed }) => {
  const { id: userId } = useUser();
  const tenants = useMembership()?.tenants;
  const isSettled = useSettingsSettled();
  const isNeeded = !given && !tenants?.length && isSettled;
  const asked = useAskedTenant(userId, isNeeded);
  const tenantId = given ?? (tenants?.length === 1 ? tenants[0]?.tenant.id : asked?.tenantId);
  const [hadUser, setHadUser] = useState(false);
  if (userId && !hadUser) setHadUser(true);
  const hasSeveral = Boolean(userId) && !given && (tenants?.length ?? 0) > 1;
  useEffect(() => {
    if (hasSeveral) console.error('TenantMembers: the user has several tenants. Pass the one to show as tenantId.');
  }, [hasSeveral]);
  const isAsking = Boolean(userId) && !given && !tenants?.length && asked === undefined;

  // Signed out: nothing of that user stays, and the server is not asked for nobody.
  if ((!tenantId && !isAsking) || (!userId && hadUser)) {
    const message = asked?.hasFailed ? tenantMembersWords.loadFailed : tenantMembersWords.refused;
    return framed ? <TenantMembersView framed title={title} state={{ kind: 'failed', message }} /> : null;
  }
  if (!isSettled || !tenantId) {
    return framed ? (
      <TenantMembersView framed title={title} state={{ kind: 'loading', message: tenantMembersLoadingMessage }} />
    ) : null;
  }
  // Another user starts from nothing: the lists and a shown link belong to the one before.
  return (
    <Members
      key={`${userId}:${tenantId}`}
      tenantId={tenantId}
      title={title}
      invitationUrl={invitationUrl}
      framed={framed}
      userId={userId}
    />
  );
};

/**
 * The members of one tenant and its open invitations: invite someone by email or with a link, change a role, remove a
 * member, send an invitation again and cancel it. A user who may not manage the members sees nothing.
 *
 * Render it for a signed-in user inside `PassflowProvider`, in a page of your own. Several can stand on one page. For
 * the whole page use `TenantMembersPage`.
 */
export const TenantMembers: FC<TenantMembersProps> = withHydration(({ tenantId, title, invitationUrl }: TenantMembersProps) => (
  <Card tenantId={tenantId} title={title} invitationUrl={invitationUrl} />
));

export type TenantMembersPageProps = TenantMembersProps;

/**
 * `TenantMembers` as a whole page: the app's logo, the title, a centred card and the branding line. Give it a route of
 * its own and put no layout around it. A user who may not manage the members sees a line that says so.
 */
export const TenantMembersPage: FC<TenantMembersPageProps> = withHydration((props: TenantMembersPageProps) => (
  <PageFrame title={props.title ?? tenantMembersTitle}>
    <Card {...props} framed />
  </PageFrame>
));
